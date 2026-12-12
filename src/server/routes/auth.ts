import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db, logAudit, withTransaction } from '../db.ts';
import {
  type AuthRequest,
  createSession,
  getEffectivePermissions,
  getHashedSetting,
  getOwnerCount,
  hashPassword,
  rateLimit,
  requireAuth,
  revokeSession,
  verifyCrmGatePass,
  verifyDirectOwnerPass,
  verifyPasscodeOverride,
  verifyPassword,
} from '../auth.ts';

const router = Router();

router.get('/status', (_req, res) => {
  const ownerCount = getOwnerCount();
  const passcodeConfigured = Boolean(
    process.env['OWNER_ADMIN_PASSCODE']?.trim() || getHashedSetting('crm_direct_pass_hash'),
  );
  const gatePassConfigured = Boolean(
    process.env['CRM_ACCESS_PASS']?.trim() || passcodeConfigured || getHashedSetting('crm_gate_pass_hash'),
  );
  res.json({
    setupRequired: ownerCount === 0,
    passcodeConfigured,
    gatePassConfigured,
  });
});

const setupOwnerSchema = z.object({
  full_name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email address required'),
  phone: z.string().trim().max(25).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

router.post('/setup-owner', rateLimit('auth-setup', 10, 15 * 60 * 1000), (req, res) => {
  const parsed = setupOwnerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid owner setup details' });
    return;
  }

  try {
    const payload = parsed.data;
    const sessionData = withTransaction(() => {
      if (getOwnerCount() > 0) {
        return null;
      }
      const uid = `owner_${crypto.randomUUID().slice(0, 8)}`;
      const passwordHash = hashPassword(payload.password);
      const info = db
        .prepare(
          `INSERT INTO users (uid, full_name, email, phone, password_hash, role_key, is_active, last_login_at)
           VALUES (?, ?, ?, ?, ?, 'owner', 1, datetime('now'))`,
        )
        .run(uid, payload.full_name, payload.email.toLowerCase(), payload.phone ?? '', passwordHash);

      const userId = Number(info.lastInsertRowid);
      const token = createSession(userId);
      const permissions = getEffectivePermissions(userId, 'owner');
      logAudit(userId, payload.email.toLowerCase(), 'OWNER_SETUP', 'users', userId, 'First-run owner account claimed');

      return {
        token,
        user: {
          id: userId,
          uid,
          full_name: payload.full_name,
          email: payload.email.toLowerCase(),
          phone: payload.phone ?? '',
          role_key: 'owner',
          two_fa_enabled: 0,
          permissions,
        },
      };
    });

    if (!sessionData) {
      res.status(409).json({ error: 'Owner account has already been configured. Please sign in.' });
      return;
    }

    res.status(201).json(sessionData);
  } catch (err) {
    console.error('Owner setup failed:', err);
    res.status(500).json({ error: 'Failed to initialize owner account' });
  }
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email address required'),
  password: z.string().min(1, 'Password is required'),
});

router.post('/login', rateLimit('auth-login', 20, 10 * 60 * 1000), (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  const user = db
    .prepare(
      `SELECT id, uid, full_name, email, phone, password_hash, role_key, is_active, two_fa_enabled
       FROM users WHERE lower(email) = ?`,
    )
    .get(email) as
    | {
        id: number;
        uid: string;
        full_name: string;
        email: string;
        phone: string;
        password_hash: string;
        role_key: string;
        is_active: number;
        two_fa_enabled: number;
      }
    | undefined;

  if (!user || !user.is_active) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const passwordValid =
    verifyPassword(password, user.password_hash) ||
    (user.role_key === 'owner' && (verifyPasscodeOverride(password) || verifyDirectOwnerPass(password)));

  if (!passwordValid) {
    logAudit(user.id, user.email, 'LOGIN_FAILED', 'auth', user.id, 'Invalid password attempt');
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  db.prepare(`UPDATE users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(
    user.id,
  );
  const token = createSession(user.id);
  const permissions = getEffectivePermissions(user.id, user.role_key);
  logAudit(user.id, user.email, 'LOGIN_SUCCESS', 'auth', user.id, `Signed in (${user.role_key})`);

  res.json({
    token,
    user: {
      id: user.id,
      uid: user.uid,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      role_key: user.role_key,
      two_fa_enabled: user.two_fa_enabled,
      permissions,
    },
  });
});

router.post('/logout', requireAuth, (req: AuthRequest, res) => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    revokeSession(header.slice('Bearer '.length).trim());
  }
  if (req.authUser) {
    logAudit(req.authUser.id, req.authUser.email, 'LOGOUT', 'auth', req.authUser.id, 'Signed out');
  }
  res.json({ success: true });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

const changePassSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

router.post('/change-password', requireAuth, (req: AuthRequest, res) => {
  const parsed = changePassSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password input' });
    return;
  }
  const user = db
    .prepare(`SELECT id, email, password_hash FROM users WHERE id = ?`)
    .get(req.authUser!.id) as { id: number; email: string; password_hash: string };

  if (!verifyPassword(parsed.data.current_password, user.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }
  const newHash = hashPassword(parsed.data.new_password);
  db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
    newHash,
    user.id,
  );
  logAudit(user.id, user.email, 'PASSWORD_CHANGED', 'users', user.id, 'User updated account password');
  res.json({ success: true, message: 'Password updated successfully.' });
});

const resetWithTokenSchema = z.object({
  email: z.string().trim().email(),
  reset_code: z.string().trim().min(6),
  new_password: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

router.post('/reset-password', rateLimit('auth-reset', 10, 15 * 60 * 1000), (req, res) => {
  const parsed = resetWithTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reset input' });
    return;
  }
  const { email, reset_code, new_password } = parsed.data;
  const user = db
    .prepare(
      `SELECT id, email, role_key, reset_token_hash, reset_token_expires FROM users WHERE lower(email) = ? AND is_active = 1`,
    )
    .get(email.toLowerCase()) as
    | {
        id: number;
        email: string;
        role_key: string;
        reset_token_hash: string | null;
        reset_token_expires: string | null;
      }
    | undefined;

  if (!user) {
    res.status(400).json({ error: 'Invalid email or recovery code' });
    return;
  }

  const passcodeMatches = user.role_key === 'owner' && verifyPasscodeOverride(reset_code);
  const tokenValid =
    user.reset_token_hash &&
    user.reset_token_expires &&
    new Date(user.reset_token_expires).getTime() > Date.now() &&
    verifyPassword(reset_code, user.reset_token_hash);

  if (!passcodeMatches && !tokenValid) {
    res.status(400).json({ error: 'Recovery code is invalid or expired' });
    return;
  }

  const newHash = hashPassword(new_password);
  db.prepare(
    `UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL, updated_at = datetime('now') WHERE id = ?`,
  ).run(newHash, user.id);
  db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(user.id);
  logAudit(user.id, user.email, 'PASSWORD_RESET', 'users', user.id, 'Password reset via verified recovery code');
  res.json({ success: true, message: 'Password has been reset. You can now sign in.' });
});

router.post('/verify-gate', rateLimit('auth-gate', 20, 10 * 60 * 1000), (req, res) => {
  const pass = String(req.body?.pass ?? '');
  if (!pass || !verifyCrmGatePass(pass)) {
    res.status(401).json({ error: 'Invalid CRM access pass' });
    return;
  }
  res.json({ unlocked: true });
});

router.post('/pass-login', rateLimit('auth-pass-login', 15, 10 * 60 * 1000), (req, res) => {
  const pass = String(req.body?.pass ?? '');
  if (!pass || !verifyDirectOwnerPass(pass)) {
    res.status(401).json({ error: 'Invalid Owner access pass' });
    return;
  }
  const owner = db
    .prepare(
      `SELECT id, uid, full_name, email, phone, role_key, is_active, two_fa_enabled
       FROM users WHERE role_key = 'owner' AND is_active = 1 ORDER BY id ASC LIMIT 1`,
    )
    .get() as
    | {
        id: number;
        uid: string;
        full_name: string;
        email: string;
        phone: string;
        role_key: string;
        is_active: number;
        two_fa_enabled: number;
      }
    | undefined;

  if (!owner) {
    res.status(409).json({ error: 'Owner account has not been initialized yet. Complete First-Run Owner Setup first.' });
    return;
  }

  db.prepare(`UPDATE users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(
    owner.id,
  );
  const token = createSession(owner.id);
  const permissions = getEffectivePermissions(owner.id, owner.role_key);
  logAudit(owner.id, owner.email, 'LOGIN_PASSCODE', 'auth', owner.id, 'Signed in via Owner Access Pass');

  res.json({
    token,
    user: {
      id: owner.id,
      uid: owner.uid,
      full_name: owner.full_name,
      email: owner.email,
      phone: owner.phone,
      role_key: owner.role_key,
      two_fa_enabled: owner.two_fa_enabled,
      permissions,
    },
  });
});

router.put('/crm-access', requireAuth, (req: AuthRequest, res) => {
  if (req.authUser?.role_key !== 'owner') {
    res.status(403).json({ error: 'Only the Owner can configure CRM bypass and access passes' });
    return;
  }
  const gatePass = req.body?.gate_pass !== undefined ? String(req.body.gate_pass).trim() : undefined;
  const directPass = req.body?.direct_pass !== undefined ? String(req.body.direct_pass).trim() : undefined;

  const upsert = db.prepare(
    `INSERT INTO business_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  );

  if (gatePass !== undefined) {
    if (gatePass.length > 0 && gatePass.length < 6) {
      res.status(400).json({ error: 'Portal gate pass must be at least 6 characters (or blank to clear)' });
      return;
    }
    upsert.run('crm_gate_pass_hash', gatePass.length > 0 ? hashPassword(gatePass) : '');
  }

  if (directPass !== undefined) {
    if (directPass.length > 0 && directPass.length < 8) {
      res.status(400).json({ error: 'Direct Owner login pass must be at least 8 characters (or blank to clear)' });
      return;
    }
    upsert.run('crm_direct_pass_hash', directPass.length > 0 ? hashPassword(directPass) : '');
  }

  logAudit(req.authUser.id, req.authUser.email, 'UPDATE_CRM_ACCESS_PASS', 'business_settings', '', 'Updated CRM access pass settings');
  res.json({ success: true });
});

export default router;
