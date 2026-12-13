import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  deleteManyDocs,
  findDocs,
  findOneDoc,
  insertDoc,
  logAudit,
  nowIso,
  updateOneDoc,
  upsertDoc,
  withStoreTransaction,
} from '../store.ts';
import {
  type AuthRequest,
  asyncHandler,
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

router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    const ownerCount = await getOwnerCount();
    const directHash = await getHashedSetting('crm_direct_pass_hash');
    const gateHash = await getHashedSetting('crm_gate_pass_hash');
    const passcodeConfigured = Boolean(process.env['OWNER_ADMIN_PASSCODE']?.trim() || directHash);
    const gatePassConfigured = Boolean(process.env['CRM_ACCESS_PASS']?.trim() || passcodeConfigured || gateHash);
    res.json({
      setupRequired: ownerCount === 0,
      passcodeConfigured,
      gatePassConfigured,
    });
  }),
);

const setupOwnerSchema = z.object({
  full_name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email address required'),
  phone: z.string().trim().max(25).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

router.post(
  '/setup-owner',
  rateLimit('auth-setup', 10, 15 * 60 * 1000),
  asyncHandler(async (req, res) => {
    const parsed = setupOwnerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid owner setup details' });
      return;
    }

    const payload = parsed.data;
    const emailLower = payload.email.toLowerCase();

    const sessionData = await withStoreTransaction(async () => {
      if ((await getOwnerCount()) > 0) {
        return null;
      }
      const uid = `owner_${crypto.randomUUID().slice(0, 8)}`;
      const passwordHash = hashPassword(payload.password);
      const now = nowIso();
      const created = await insertDoc('users', {
        uid,
        full_name: payload.full_name,
        email: emailLower,
        phone: payload.phone ?? '',
        password_hash: passwordHash,
        role_key: 'owner',
        is_active: 1,
        two_fa_enabled: 0,
        last_login_at: now,
        reset_token_hash: null,
        reset_token_expires: null,
        created_at: now,
        updated_at: now,
      });

      const userId = Number(created['id']);
      const token = await createSession(userId);
      const permissions = await getEffectivePermissions(userId, 'owner');
      await logAudit(userId, emailLower, 'OWNER_SETUP', 'users', userId, 'First-run owner account claimed');

      return {
        token,
        user: {
          id: userId,
          uid,
          full_name: payload.full_name,
          email: emailLower,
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
  }),
);

const loginSchema = z.object({
  email: z.string().trim().email('Valid email address required'),
  password: z.string().min(1, 'Password is required'),
});

router.post(
  '/login',
  rateLimit('auth-login', 20, 10 * 60 * 1000),
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credentials' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const password = parsed.data.password;

    const user = await findOneDoc('users', { email });
    if (!user || !Number(user['is_active'])) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const userId = Number(user['id']);
    const roleKey = String(user['role_key']);
    const passwordValid =
      verifyPassword(password, String(user['password_hash'] ?? '')) ||
      (roleKey === 'owner' && (verifyPasscodeOverride(password) || (await verifyDirectOwnerPass(password))));

    if (!passwordValid) {
      await logAudit(userId, String(user['email']), 'LOGIN_FAILED', 'auth', userId, 'Invalid password attempt');
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const now = nowIso();
    await updateOneDoc('users', { id: userId }, { last_login_at: now, updated_at: now });
    const token = await createSession(userId);
    const permissions = await getEffectivePermissions(userId, roleKey);
    await logAudit(userId, String(user['email']), 'LOGIN_SUCCESS', 'auth', userId, `Signed in (${roleKey})`);

    res.json({
      token,
      user: {
        id: userId,
        uid: String(user['uid']),
        full_name: String(user['full_name']),
        email: String(user['email']),
        phone: String(user['phone'] ?? ''),
        role_key: roleKey,
        two_fa_enabled: Number(user['two_fa_enabled'] ?? 0),
        permissions,
      },
    });
  }),
);

router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req: AuthRequest, res) => {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      await revokeSession(header.slice('Bearer '.length).trim());
    }
    if (req.authUser) {
      await logAudit(req.authUser.id, req.authUser.email, 'LOGOUT', 'auth', req.authUser.id, 'Signed out');
    }
    res.json({ success: true });
  }),
);

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

const changePassSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

router.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = changePassSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid password input' });
      return;
    }
    const user = await findOneDoc('users', { id: req.authUser!.id });
    if (!user || !verifyPassword(parsed.data.current_password, String(user['password_hash'] ?? ''))) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    const newHash = hashPassword(parsed.data.new_password);
    await updateOneDoc('users', { id: req.authUser!.id }, { password_hash: newHash, updated_at: nowIso() });
    await logAudit(req.authUser!.id, req.authUser!.email, 'PASSWORD_CHANGED', 'users', req.authUser!.id, 'User updated account password');
    res.json({ success: true, message: 'Password updated successfully.' });
  }),
);

const resetWithTokenSchema = z.object({
  email: z.string().trim().email(),
  reset_code: z.string().trim().min(6),
  new_password: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

router.post(
  '/reset-password',
  rateLimit('auth-reset', 10, 15 * 60 * 1000),
  asyncHandler(async (req, res) => {
    const parsed = resetWithTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reset input' });
      return;
    }
    const { email, reset_code, new_password } = parsed.data;
    const user = await findOneDoc('users', { email: email.toLowerCase(), is_active: 1 });
    if (!user) {
      res.status(400).json({ error: 'Invalid email or recovery code' });
      return;
    }

    const userId = Number(user['id']);
    const roleKey = String(user['role_key']);
    const resetHash = user['reset_token_hash'] ? String(user['reset_token_hash']) : null;
    const resetExpires = user['reset_token_expires'] ? String(user['reset_token_expires']) : null;

    const passcodeMatches = roleKey === 'owner' && verifyPasscodeOverride(reset_code);
    const tokenValid =
      Boolean(resetHash && resetExpires) &&
      new Date(resetExpires!).getTime() > Date.now() &&
      verifyPassword(reset_code, resetHash!);

    if (!passcodeMatches && !tokenValid) {
      res.status(400).json({ error: 'Recovery code is invalid or expired' });
      return;
    }

    const newHash = hashPassword(new_password);
    await updateOneDoc(
      'users',
      { id: userId },
      { password_hash: newHash, reset_token_hash: null, reset_token_expires: null, updated_at: nowIso() },
    );
    await deleteManyDocs('sessions', { user_id: userId });
    await logAudit(userId, String(user['email']), 'PASSWORD_RESET', 'users', userId, 'Password reset via verified recovery code');
    res.json({ success: true, message: 'Password has been reset. You can now sign in.' });
  }),
);

router.post(
  '/verify-gate',
  rateLimit('auth-gate', 20, 10 * 60 * 1000),
  asyncHandler(async (req, res) => {
    const pass = String(req.body?.pass ?? '');
    if (!pass || !(await verifyCrmGatePass(pass))) {
      res.status(401).json({ error: 'Invalid CRM access pass' });
      return;
    }
    res.json({ unlocked: true });
  }),
);

router.post(
  '/pass-login',
  rateLimit('auth-pass-login', 15, 10 * 60 * 1000),
  asyncHandler(async (req, res) => {
    const pass = String(req.body?.pass ?? '');
    if (!pass || !(await verifyDirectOwnerPass(pass))) {
      res.status(401).json({ error: 'Invalid Owner access pass' });
      return;
    }
    const owners = await findDocs('users', { role_key: 'owner', is_active: 1 }, { sort: { id: 1 }, limit: 1 });
    const owner = owners[0];
    if (!owner) {
      res.status(409).json({ error: 'Owner account has not been initialized yet. Complete First-Run Owner Setup first.' });
      return;
    }

    const ownerId = Number(owner['id']);
    const now = nowIso();
    await updateOneDoc('users', { id: ownerId }, { last_login_at: now, updated_at: now });
    const token = await createSession(ownerId);
    const permissions = await getEffectivePermissions(ownerId, String(owner['role_key']));
    await logAudit(ownerId, String(owner['email']), 'LOGIN_PASSCODE', 'auth', ownerId, 'Signed in via Owner Access Pass');

    res.json({
      token,
      user: {
        id: ownerId,
        uid: String(owner['uid']),
        full_name: String(owner['full_name']),
        email: String(owner['email']),
        phone: String(owner['phone'] ?? ''),
        role_key: String(owner['role_key']),
        two_fa_enabled: Number(owner['two_fa_enabled'] ?? 0),
        permissions,
      },
    });
  }),
);

router.put(
  '/crm-access',
  requireAuth,
  asyncHandler(async (req: AuthRequest, res) => {
    if (req.authUser?.role_key !== 'owner') {
      res.status(403).json({ error: 'Only the Owner can configure CRM bypass and access passes' });
      return;
    }
    const gatePass = req.body?.gate_pass !== undefined ? String(req.body.gate_pass).trim() : undefined;
    const directPass = req.body?.direct_pass !== undefined ? String(req.body.direct_pass).trim() : undefined;
    const now = nowIso();

    if (gatePass !== undefined) {
      if (gatePass.length > 0 && gatePass.length < 6) {
        res.status(400).json({ error: 'Portal gate pass must be at least 6 characters (or blank to clear)' });
        return;
      }
      await upsertDoc('business_settings', { key: 'crm_gate_pass_hash' }, {
        key: 'crm_gate_pass_hash',
        value: gatePass.length > 0 ? hashPassword(gatePass) : '',
        updated_at: now,
      });
    }

    if (directPass !== undefined) {
      if (directPass.length > 0 && directPass.length < 8) {
        res.status(400).json({ error: 'Direct Owner login pass must be at least 8 characters (or blank to clear)' });
        return;
      }
      await upsertDoc('business_settings', { key: 'crm_direct_pass_hash' }, {
        key: 'crm_direct_pass_hash',
        value: directPass.length > 0 ? hashPassword(directPass) : '',
        updated_at: now,
      });
    }

    await logAudit(req.authUser.id, req.authUser.email, 'UPDATE_CRM_ACCESS_PASS', 'business_settings', '', 'Updated CRM access pass settings');
    res.json({ success: true });
  }),
);

export default router;
