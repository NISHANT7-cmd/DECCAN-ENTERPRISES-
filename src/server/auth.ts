import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  countDocs,
  deleteOneDoc,
  findDocs,
  findOneDoc,
  insertDoc,
  logAudit,
  nowIso,
  upsertDoc,
} from './store.ts';

let cachedSecret: string | null = null;
async function getSessionSecret(): Promise<string> {
  const envSecret = process.env['SESSION_SECRET']?.trim();
  if (envSecret) return envSecret;
  if (cachedSecret) return cachedSecret;
  try {
    const row = await findOneDoc('business_settings', { key: 'internal_session_secret' });
    if (row?.['value']) {
      cachedSecret = String(row['value']);
      return cachedSecret;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    await upsertDoc('business_settings', { key: 'internal_session_secret' }, {
      key: 'internal_session_secret',
      value: generated,
      updated_at: nowIso(),
    });
    const saved = await findOneDoc('business_settings', { key: 'internal_session_secret' });
    cachedSecret = saved?.['value'] ? String(saved['value']) : generated;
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

export function asyncHandler(
  fn: (req: AuthRequest, res: Response, next: NextFunction) => Promise<void> | void,
) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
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

async function hashToken(rawToken: string): Promise<string> {
  const secret = await getSessionSecret();
  return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
}

export async function createSession(userId: number): Promise<string> {
  const rawToken = crypto.randomBytes(36).toString('base64url');
  const tokenHash = await hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  await insertDoc('sessions', {
    token_hash: tokenHash,
    user_id: userId,
    expires_at: expiresAt,
    created_at: nowIso(),
  });
  return `${rawToken}.${tokenHash.slice(0, 16)}`;
}

export async function revokeSession(bearerToken: string): Promise<void> {
  const rawToken = bearerToken.split('.')[0];
  if (!rawToken) return;
  const tokenHash = await hashToken(rawToken);
  await deleteOneDoc('sessions', { token_hash: tokenHash });
}

export async function getEffectivePermissions(userId: number, roleKey: string): Promise<string[]> {
  if (roleKey === 'owner') {
    const allPerms = await findDocs('permissions');
    return allPerms.map((p) => String(p['key']));
  }
  const roleRows = await findDocs('role_permissions', { role_key: roleKey });
  const permSet = new Set(roleRows.map((r) => String(r['permission_key'])));

  const userOverrides = await findDocs('user_permissions', { user_id: userId });
  for (const ov of userOverrides) {
    const key = String(ov['permission_key']);
    if (Number(ov['allowed'])) permSet.add(key);
    else permSet.delete(key);
  }
  return Array.from(permSet);
}

export async function getOwnerCount(): Promise<number> {
  return countDocs('users', { role_key: 'owner', is_active: 1 });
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

export async function getHashedSetting(key: string): Promise<string> {
  const row = await findOneDoc('business_settings', { key });
  return row?.['value'] ? String(row['value']).trim() : '';
}

export async function verifyDirectOwnerPass(passcode: string): Promise<boolean> {
  if (!passcode) return false;
  if (verifyPasscodeOverride(passcode)) return true;
  const dbHash = await getHashedSetting('crm_direct_pass_hash');
  return dbHash ? verifyPassword(passcode, dbHash) : false;
}

export async function verifyCrmGatePass(passcode: string): Promise<boolean> {
  if (!passcode) return false;
  if (timingSafeMatch(passcode, process.env['CRM_ACCESS_PASS'])) return true;
  if (await verifyDirectOwnerPass(passcode)) return true;
  const gateHash = await getHashedSetting('crm_gate_pass_hash');
  return gateHash ? verifyPassword(passcode, gateHash) : false;
}

export const requireAuth = asyncHandler(async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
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
  const tokenHash = await hashToken(rawToken);
  if (tokenHash.slice(0, 16) !== sigCheck) {
    res.status(401).json({ error: 'Invalid session signature' });
    return;
  }

  const session = await findOneDoc('sessions', { token_hash: tokenHash });
  if (!session || new Date(String(session['expires_at'])).getTime() < Date.now()) {
    if (session) {
      await deleteOneDoc('sessions', { token_hash: tokenHash });
    }
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  const userDoc = await findOneDoc('users', { id: Number(session['user_id']) });
  if (!userDoc || !Number(userDoc['is_active'])) {
    res.status(403).json({ error: 'Account is inactive or revoked' });
    return;
  }

  const userId = Number(userDoc['id']);
  const roleKey = String(userDoc['role_key']);

  req.authUser = {
    id: userId,
    uid: String(userDoc['uid']),
    full_name: String(userDoc['full_name']),
    email: String(userDoc['email']),
    phone: String(userDoc['phone'] ?? ''),
    role_key: roleKey,
    is_active: Number(userDoc['is_active']),
    two_fa_enabled: Number(userDoc['two_fa_enabled'] ?? 0),
    permissions: await getEffectivePermissions(userId, roleKey),
  };
  req.authTokenHash = tokenHash;
  next();
});

export const requirePermission = (permissionKey: string) => {
  return asyncHandler(async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (user.role_key === 'owner' || user.permissions.includes(permissionKey)) {
      next();
      return;
    }
    await logAudit(
      user.id,
      user.email,
      'ACCESS_DENIED',
      'permission',
      permissionKey,
      `Blocked unauthorized access attempt to ${req.path}`,
    );
    res.status(403).json({ error: `Permission denied: requires ${permissionKey}` });
  });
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
