import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, logAudit } from './db.ts';

let cachedSecret: string | null = null;
function getSessionSecret(): string {
  const envSecret = process.env['SESSION_SECRET']?.trim();
  if (envSecret) return envSecret;
  if (cachedSecret) return cachedSecret;
  try {
    const row = db
      .prepare(`SELECT value FROM business_settings WHERE key = 'internal_session_secret'`)
      .get() as { value: string } | undefined;
    if (row?.value) {
      cachedSecret = row.value;
      return cachedSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    db.prepare(
      `INSERT INTO business_settings (key, value, updated_at) VALUES ('internal_session_secret', ?, datetime('now'))
       ON CONFLICT(key) DO NOTHING`,
    ).run(generated);
    const saved = db
      .prepare(`SELECT value FROM business_settings WHERE key = 'internal_session_secret'`)
      .get() as { value: string } | undefined;
    cachedSecret = saved?.value || generated;
    return cachedSecret;
  } catch {
    cachedSecret = crypto.randomBytes(32).toString('hex');
    return cachedSecret;
  }
}

const SESSION_TTL_HOURS = 24 * 7;

export interface AuthenticatedUser {
  id: number;
  uid: string;
  full_name: string;
  email: string;
  phone: string;
  role_key: string;
  is_active: number;
  two_fa_enabled: number;
  permissions: string[];
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  authTokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashToken(rawToken: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(rawToken).digest('hex');
}

export function createSession(userId: number): string {
  const rawToken = crypto.randomBytes(36).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`).run(
    tokenHash,
    userId,
    expiresAt,
  );
  return `${rawToken}.${tokenHash.slice(0, 16)}`;
}

export function revokeSession(bearerToken: string): void {
  const rawToken = bearerToken.split('.')[0];
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
}

export function getEffectivePermissions(userId: number, roleKey: string): string[] {
  if (roleKey === 'owner') {
    const allPerms = db.prepare(`SELECT key FROM permissions`).all() as Array<{ key: string }>;
    return allPerms.map((p) => p.key);
  }
  const roleRows = db
    .prepare(`SELECT permission_key FROM role_permissions WHERE role_key = ?`)
    .all(roleKey) as Array<{ permission_key: string }>;
  const permSet = new Set(roleRows.map((r) => r.permission_key));

  const userOverrides = db
    .prepare(`SELECT permission_key, allowed FROM user_permissions WHERE user_id = ?`)
    .all(userId) as Array<{ permission_key: string; allowed: number }>;
  for (const ov of userOverrides) {
    if (ov.allowed) permSet.add(ov.permission_key);
    else permSet.delete(ov.permission_key);
  }
  return Array.from(permSet);
}

export function getOwnerCount(): number {
  const row = db
    .prepare(`SELECT COUNT(*) as cnt FROM users WHERE role_key = 'owner' AND is_active = 1`)
    .get() as { cnt: number };
  return row?.cnt ?? 0;
}

export function timingSafeMatch(input: string, secret: string | undefined): boolean {
  if (!secret || secret.trim().length === 0) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(secret.trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyPasscodeOverride(passcode: string): boolean {
  return timingSafeMatch(passcode, process.env['OWNER_ADMIN_PASSCODE']);
}

export function getHashedSetting(key: string): string {
  const row = db.prepare(`SELECT value FROM business_settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  return row?.value?.trim() || '';
}

export function verifyDirectOwnerPass(passcode: string): boolean {
  if (!passcode) return false;
  if (verifyPasscodeOverride(passcode)) return true;
  const dbHash = getHashedSetting('crm_direct_pass_hash');
  return dbHash ? verifyPassword(passcode, dbHash) : false;
}

export function verifyCrmGatePass(passcode: string): boolean {
  if (!passcode) return false;
  if (timingSafeMatch(passcode, process.env['CRM_ACCESS_PASS'])) return true;
  if (verifyDirectOwnerPass(passcode)) return true;
  const gateHash = getHashedSetting('crm_gate_pass_hash');
  return gateHash ? verifyPassword(passcode, gateHash) : false;
}


export const requireAuth = (req: AuthRequest, res: Response, next: NextFunction): void => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const [rawToken, sigCheck] = token.split('.');
  if (!rawToken || !sigCheck) {
    res.status(401).json({ error: 'Invalid session token format' });
    return;
  }
  const tokenHash = hashToken(rawToken);
  if (tokenHash.slice(0, 16) !== sigCheck) {
    res.status(401).json({ error: 'Invalid session signature' });
    return;
  }

  const session = db
    .prepare(`SELECT user_id, expires_at FROM sessions WHERE token_hash = ?`)
    .get(tokenHash) as { user_id: number; expires_at: string } | undefined;

  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    if (session) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    }
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, uid, full_name, email, phone, role_key, is_active, two_fa_enabled FROM users WHERE id = ?`,
    )
    .get(session.user_id) as Omit<AuthenticatedUser, 'permissions'> | undefined;

  if (!user || !user.is_active) {
    res.status(403).json({ error: 'Account is inactive or revoked' });
    return;
  }

  req.authUser = {
    ...user,
    permissions: getEffectivePermissions(user.id, user.role_key),
  };
  req.authTokenHash = tokenHash;
  next();
};

export const requirePermission = (permissionKey: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (user.role_key === 'owner' || user.permissions.includes(permissionKey)) {
      next();
      return;
    }
    logAudit(
      user.id,
      user.email,
      'ACCESS_DENIED',
      'permission',
      permissionKey,
      `Blocked unauthorized access attempt to ${req.path}`,
    );
    res.status(403).json({ error: `Permission denied: requires ${permissionKey}` });
  };
};

// Simple in-memory sliding-window rate limiter for auth and public enquiry endpoints
const rateBuckets = new Map<string, number[]>();

export function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const history = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}
