import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { DeccanLogo } from '../DeccanLogo.tsx';
import { apiFetch, setAuthToken } from '../../lib/api.ts';
import type { AuthUser } from '../../types/index.ts';

interface AuthGateProps {
  isDirectBypass?: boolean;
  initialGatePass?: string | null;
  onAuthenticated: (user: AuthUser) => void;
  onBackToSite: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  isDirectBypass = false,
  initialGatePass = null,
  onAuthenticated,
  onBackToSite,
}) => {
  const [checking, setChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [passcodeConfigured, setPasscodeConfigured] = useState(false);
  const [gateUnlocked, setGateUnlocked] = useState(isDirectBypass);
  const [mode, setMode] = useState<'login' | 'pass_login' | 'setup' | 'reset'>('login');

  const [gatePassInput, setGatePassInput] = useState('');
  const [directPassInput, setDirectPassInput] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const status = await apiFetch<{
          setupRequired: boolean;
          passcodeConfigured: boolean;
          gatePassConfigured: boolean;
        }>('/api/auth/status');
        if (!active) return;
        setSetupRequired(status.setupRequired);
        setPasscodeConfigured(status.passcodeConfigured);
        setMode(status.setupRequired ? 'setup' : 'login');

        if (!isDirectBypass && initialGatePass) {
          // Try direct Owner pass login first if setup is already done; otherwise verify gate pass
          if (!status.setupRequired) {
            try {
              const directRes = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/pass-login', {
                method: 'POST',
                body: JSON.stringify({ pass: initialGatePass }),
              });
              if (!active) return;
              setAuthToken(directRes.token);
              onAuthenticated(directRes.user);
              return;
            } catch {
              // Fall back to gate check below
            }
          }
          try {
            await apiFetch('/api/auth/verify-gate', {
              method: 'POST',
              body: JSON.stringify({ pass: initialGatePass }),
            });
            if (active) setGateUnlocked(true);
          } catch {
            if (active) setError('Access pass is invalid or expired.');
          }
        }
      } catch {
        if (active) setMode('login');
      } finally {
        if (active) setChecking(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [isDirectBypass, initialGatePass, onAuthenticated]);

  const handleUnlockGate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // If owner account already exists and pass matches Direct Owner Pass, sign in directly
      if (!setupRequired) {
        try {
          const directRes = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/pass-login', {
            method: 'POST',
            body: JSON.stringify({ pass: gatePassInput }),
          });
          setAuthToken(directRes.token);
          onAuthenticated(directRes.user);
          return;
        } catch {
          // Continue to verify gate-only pass
        }
      }
      await apiFetch('/api/auth/verify-gate', {
        method: 'POST',
        body: JSON.stringify({ pass: gatePassInput }),
      });
      setGatePassInput('');
      setGateUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid CRM access pass');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/setup-owner', {
        method: 'POST',
        body: JSON.stringify({ full_name: fullName, email, phone, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete owner setup');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid credentials');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDirectPassLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/pass-login', {
        method: 'POST',
        body: JSON.stringify({ pass: directPassInput }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Owner access pass');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, reset_code: resetCode, new_password: password }),
      });
      setSuccessMsg(res.message);
      setPassword('');
      setResetCode('');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FBFD] px-3 py-6 sm:px-4 sm:py-10">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <DeccanLogo variant="color" compact />
          <button
            type="button"
            onClick={onBackToSite}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[#64748B] hover:bg-[#F8FBFD] hover:text-[#005EB8]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Website
          </button>
        </div>

        {checking ? (
          <div className="py-12 text-center text-sm text-[#64748B]">Verifying security status...</div>
        ) : !gateUnlocked ? (
          <form onSubmit={handleUnlockGate} className="mt-7 space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#102A43]">
                <ShieldAlert className="h-4 w-4 text-[#F59E0B]" />
                Restricted CRM Access Gate
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                Internal business management is not linked on the public website. Enter your authorized CRM Access Pass or open your private direct bypass URL.
              </p>
            </div>

            {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}

            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">CRM Access Pass</label>
              <input
                type="password"
                required
                value={gatePassInput}
                onChange={(e) => setGatePassInput(e.target.value)}
                placeholder="Enter authorized access pass"
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-lg bg-[#005EB8] py-2.5 text-sm font-semibold text-white hover:bg-[#004c96] disabled:opacity-50"
            >
              {submitting ? 'Verifying Pass...' : 'Unlock CRM Portal'}
            </button>
          </form>
        ) : mode === 'setup' ? (
          <form onSubmit={handleSetupOwner} className="mt-7 space-y-4">
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#005EB8]">
                <ShieldCheck className="h-4 w-4" />
                First-Run Owner Account Setup
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#102A43]">
                Claim the primary Owner account for DECCAN ENTERPRISES. Public registration is disabled once claimed.
              </p>
            </div>

            {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}

            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">Owner Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Proprietor Name"
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">Owner Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="deccanenterprises.in@gmail.com"
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">Phone Number</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 91753 59798"
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">Create Strong Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-lg bg-[#005EB8] py-2.5 text-sm font-semibold text-white hover:bg-[#004c96] disabled:opacity-50"
            >
              {submitting ? 'Creating Owner Account...' : 'Claim Owner CRM Access'}
            </button>
          </form>
        ) : mode === 'reset' ? (
          <form onSubmit={handleResetPassword} className="mt-7 space-y-4">
            <div className="flex items-center gap-2 text-base font-heading font-semibold text-[#102A43]">
              <KeyRound className="h-5 w-5 text-[#005EB8]" />
              Reset Account Password
            </div>
            <p className="text-xs text-[#64748B]">
              Enter your registered email and the one-time recovery code issued by the Owner (or configured server admin passcode).
            </p>
            {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}
            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm focus:border-[#005EB8] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">Recovery Code</label>
              <input
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="8-character code"
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm font-mono focus:border-[#005EB8] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#102A43]">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm focus:border-[#005EB8] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-lg bg-[#005EB8] py-2.5 text-sm font-semibold text-white hover:bg-[#004c96] disabled:opacity-50"
            >
              {submitting ? 'Resetting...' : 'Reset Password'}
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode('login');
              }}
              className="w-full text-center text-xs font-medium text-[#005EB8] hover:underline"
            >
              Back to Sign In
            </button>
          </form>
        ) : (
          <div className="mt-7 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-[#005EB8]" />
              <h1 className="font-heading text-xl font-bold text-[#102A43]">Owner & Staff CRM Login</h1>
            </div>
            <p className="text-xs text-[#64748B]">
              Authorized access only. All actions are verified server-side and recorded in audit logs.
            </p>

            {passcodeConfigured && (
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'login' ? 'bg-white text-[#005EB8] shadow-xs' : 'text-[#64748B]'
                  }`}
                >
                  Email & Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('pass_login');
                  }}
                  className={`min-h-[40px] rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'pass_login' ? 'bg-white text-[#005EB8] shadow-xs' : 'text-[#64748B]'
                  }`}
                >
                  Direct Owner Pass
                </button>
              </div>
            )}

            {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}
            {successMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                {successMsg}
              </div>
            )}

            {mode === 'pass_login' ? (
              <form onSubmit={handleDirectPassLogin} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#102A43]">Owner Direct Access Pass</label>
                  <input
                    type="password"
                    required
                    value={directPassInput}
                    onChange={(e) => setDirectPassInput(e.target.value)}
                    placeholder="Enter Owner Direct Access Pass"
                    className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] w-full rounded-lg bg-[#005EB8] py-2.5 text-sm font-semibold text-white hover:bg-[#004c96] disabled:opacity-50"
                >
                  {submitting ? 'Authenticating...' : 'Enter CRM via Pass'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#102A43]">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@deccanenterprises.in"
                    className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-[#102A43]">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('reset');
                      }}
                      className="text-xs font-medium text-[#005EB8] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-lg border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-[#102A43] focus:border-[#005EB8] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] w-full rounded-lg bg-[#005EB8] py-2.5 text-sm font-semibold text-white hover:bg-[#004c96] disabled:opacity-50"
                >
                  {submitting ? 'Signing In...' : 'Sign In to CRM'}
                </button>
                {setupRequired && (
                  <button
                    type="button"
                    onClick={() => setMode('setup')}
                    className="w-full text-center text-xs font-medium text-[#005EB8] hover:underline"
                  >
                    Initialize Owner Account
                  </button>
                )}
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
