import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, KeyRound, Link2, Plus, Shield, UserCog } from 'lucide-react';
import { adminFetch } from '../../lib/api.ts';
import type { AuthUser } from '../../types/index.ts';
import { LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

interface SystemModuleProps {
  initialTab?: 'staff' | 'audit' | 'website' | 'settings';
  currentUser: AuthUser;
  onNotify: (msg: string, isError?: boolean) => void;
  onBusinessSettingsSaved?: () => void;
}

export const SystemModule: React.FC<SystemModuleProps> = ({
  initialTab = 'settings',
  currentUser,
  onNotify,
  onBusinessSettingsSaved,
}) => {
  const [tab, setTab] = useState<'staff' | 'audit' | 'website' | 'settings'>(initialTab);
  const [loading, setLoading] = useState(true);

  const [biz, setBiz] = useState<Record<string, string>>({});
  const [web, setWeb] = useState<Record<string, unknown>>({});
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [staffData, setStaffData] = useState<{
    users: Array<Record<string, unknown>>;
    roles: Array<Record<string, unknown>>;
  }>({ users: [], roles: [] });

  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffForm, setStaffForm] = useState({ full_name: '', email: '', phone: '', role_key: 'sales_staff', password: '' });
  const [resetResult, setResetResult] = useState<{ email: string; code: string } | null>(null);
  const [passForm, setPassForm] = useState({ current_password: '', new_password: '' });
  const [crmPassForm, setCrmPassForm] = useState({ gate_pass: '', direct_pass: '' });
  const [copiedBypass, setCopiedBypass] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'settings' || tab === 'website') {
        const res = await adminFetch<{ business: Record<string, string>; website: Record<string, unknown> }>('/api/admin/settings');
        setBiz(res.business);
        setWeb(res.website);
      } else if (tab === 'audit') {
        const res = await adminFetch<{ logs: Array<Record<string, unknown>> }>('/api/admin/audit-logs');
        setLogs(res.logs);
      } else if (tab === 'staff') {
        const res = await adminFetch<{ users: Array<Record<string, unknown>>; roles: Array<Record<string, unknown>> }>('/api/admin/staff');
        setStaffData(res);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load system data', true);
    } finally {
      setLoading(false);
    }
  }, [tab, onNotify]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const saveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/settings/business', { method: 'PUT', body: JSON.stringify(biz) });
      onNotify('Business settings saved');
      onBusinessSettingsSaved?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings', true);
    }
  };

  const saveWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/settings/website', { method: 'PUT', body: JSON.stringify(web) });
      onNotify('Public website content updated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save website content', true);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/staff', { method: 'POST', body: JSON.stringify(staffForm) });
      onNotify('Staff account created');
      setStaffModalOpen(false);
      setStaffForm({ full_name: '', email: '', phone: '', role_key: 'sales_staff', password: '' });
      loadTab();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create staff user', true);
    }
  };

  const handleIssueResetCode = async (userId: number, email: string) => {
    try {
      const res = await adminFetch<{ resetCode: string }>(`/api/admin/staff/${userId}/reset-token`, { method: 'POST' });
      setResetResult({ email, code: res.resetCode });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate reset code', true);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify(passForm) });
      onNotify('Password updated');
      setPassForm({ current_password: '', new_password: '' });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to change password', true);
    }
  };

  const handleSaveCrmAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, string> = {};
      if (crmPassForm.gate_pass.trim()) payload['gate_pass'] = crmPassForm.gate_pass.trim();
      if (crmPassForm.direct_pass.trim()) payload['direct_pass'] = crmPassForm.direct_pass.trim();
      if (Object.keys(payload).length === 0) {
        onNotify('Enter at least one access pass to update', true);
        return;
      }
      await adminFetch('/api/auth/crm-access', { method: 'PUT', body: JSON.stringify(payload) });
      onNotify('CRM access pass updated securely');
      setCrmPassForm({ gate_pass: '', direct_pass: '' });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update CRM access passes', true);
    }
  };

  const handleCopyBypassLink = async () => {
    const bypassUrl = `${window.location.origin}/deccan-crm`;
    try {
      await navigator.clipboard.writeText(bypassUrl);
      setCopiedBypass(true);
      onNotify('Direct CRM bypass link copied to clipboard');
      window.setTimeout(() => setCopiedBypass(false), 2500);
    } catch {
      onNotify(`Direct CRM link: ${bypassUrl}`);
    }
  };

  const handleAuthorizedExport = async () => {
    try {
      const dump = await adminFetch('/api/admin/export/database');
      const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `deccan_enterprises_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Authorized JSON backup downloaded');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup export failed', true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">System Administration & Settings</h1>
          <p className="text-xs text-[#64748B] sm:text-sm">Manage business configuration, website CMS, role-based staff access, and audit logs.</p>
        </div>
        <div className="scrollbar-transparent flex w-full max-w-full overflow-x-auto whitespace-nowrap rounded-lg border border-[#E2E8F0] bg-white p-1 sm:w-auto">
          {([
            ['settings', 'Business Settings'],
            ['website', 'Website CMS'],
            ['staff', 'Staff & RBAC'],
            ['audit', 'Audit Logs'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`min-h-[36px] shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === key ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <LoadingPanel label="Loading system configuration..." />
      ) : tab === 'settings' ? (
        <div className="grid gap-5 lg:grid-cols-12 lg:gap-6">
          <form onSubmit={saveBusiness} className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-6 lg:col-span-8">
            <h2 className="font-heading text-base font-semibold text-[#102A43]">Business Profile, GSTIN & Banking</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="mb-1 block text-xs font-medium">Company Name</label><input type="text" value={biz['company_name'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, company_name: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
              <div><label className="mb-1 block text-xs font-medium">Phone</label><input type="text" value={biz['phone'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, phone: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
              <div><label className="mb-1 block text-xs font-medium">Email</label><input type="email" value={biz['email'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, email: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
              <div><label className="mb-1 block text-xs font-medium">GSTIN (Shown on Invoices)</label><input type="text" value={biz['gstin'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} placeholder="Enter registered GSTIN" className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" /></div>
              <div><label className="mb-1 block text-xs font-medium">Bank Name</label><input type="text" value={biz['bank_name'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, bank_name: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
              <div><label className="mb-1 block text-xs font-medium">Bank Account Number</label><input type="text" value={biz['bank_account_no'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, bank_account_no: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" /></div>
              <div><label className="mb-1 block text-xs font-medium">Bank IFSC</label><input type="text" value={biz['bank_ifsc'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, bank_ifsc: e.target.value.toUpperCase() }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" /></div>
              <div><label className="mb-1 block text-xs font-medium">Branch</label><input type="text" value={biz['bank_branch'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, bank_branch: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div><label className="mb-1 block text-xs font-medium">Invoice Prefix</label><input type="text" value={biz['invoice_prefix'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, invoice_prefix: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" /></div>
              <div><label className="mb-1 block text-xs font-medium">Quotation Prefix</label><input type="text" value={biz['quotation_prefix'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, quotation_prefix: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" /></div>
              <div><label className="mb-1 block text-xs font-medium">Order Prefix</label><input type="text" value={biz['order_prefix'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, order_prefix: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" /></div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Registered Address</label>
              <textarea rows={2} value={biz['address'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, address: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Default Quotation & Invoice Terms</label>
              <textarea rows={3} value={biz['terms_and_conditions'] ?? ''} onChange={(e) => setBiz((p) => ({ ...p, terms_and_conditions: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <button type="submit" className="min-h-[44px] w-full rounded-lg bg-[#005EB8] px-5 py-2.5 text-sm font-semibold text-white sm:w-auto">Save Business Settings</button>
          </form>

          <div className="space-y-5 lg:col-span-4 lg:space-y-6">
            <form onSubmit={handleChangeOwnPassword} className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
              <div className="flex items-center gap-2 font-heading text-sm font-semibold text-[#102A43]">
                <KeyRound className="h-4 w-4 text-[#005EB8]" /> Update Your Password
              </div>
              <input type="password" required placeholder="Current Password" value={passForm.current_password} onChange={(e) => setPassForm((p) => ({ ...p, current_password: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
              <input type="password" required minLength={8} placeholder="New Password (8+ chars)" value={passForm.new_password} onChange={(e) => setPassForm((p) => ({ ...p, new_password: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
              <button type="submit" className="min-h-[40px] w-full rounded-lg bg-[#102A43] py-2 text-xs font-semibold text-white">Update Password</button>
            </form>

            {currentUser.role_key === 'owner' && (
              <>
                <form onSubmit={handleSaveCrmAccess} className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
                  <div className="flex items-center gap-2 font-heading text-sm font-semibold text-[#102A43]">
                    <Link2 className="h-4 w-4 text-[#005EB8]" /> CRM Bypass Link & Access Pass
                  </div>
                  <p className="text-xs text-[#64748B]">
                    CRM is hidden from the public website. Bookmark your direct link or set custom hashed passes below:
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] px-3 py-2">
                    <span className="truncate font-mono text-xs text-[#005EB8]">/deccan-crm</span>
                    <button
                      type="button"
                      onClick={handleCopyBypassLink}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1 text-xs font-semibold text-[#102A43] hover:text-[#005EB8]"
                    >
                      {copiedBypass ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedBypass ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Portal Gate Pass (unlocks /admin)</label>
                    <input
                      type="password"
                      minLength={6}
                      placeholder="Set 6+ char gate pass"
                      value={crmPassForm.gate_pass}
                      onChange={(e) => setCrmPassForm((p) => ({ ...p, gate_pass: e.target.value }))}
                      className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Direct Owner Login Pass (8+ chars)</label>
                    <input
                      type="password"
                      minLength={8}
                      placeholder="Set 8+ char direct Owner pass"
                      value={crmPassForm.direct_pass}
                      onChange={(e) => setCrmPassForm((p) => ({ ...p, direct_pass: e.target.value }))}
                      className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
                    />
                  </div>
                  <button type="submit" className="min-h-[40px] w-full rounded-lg bg-[#005EB8] py-2 text-xs font-semibold text-white">
                    Save Access Passes
                  </button>
                </form>

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
                  <div className="flex items-center gap-2 font-heading text-sm font-semibold text-[#102A43]">
                    <Shield className="h-4 w-4 text-[#005EB8]" /> Authorized Data Backup
                  </div>
                  <p className="mt-1 text-xs text-[#64748B]">Export a complete JSON snapshot of customers, catalog, orders, invoices, and ledgers.</p>
                  <button type="button" onClick={handleAuthorizedExport} className="mt-3 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#E2E8F0] py-2 text-xs font-semibold text-[#005EB8] hover:bg-[#F8FBFD]">
                    <Download className="h-4 w-4" /> Download Owner Backup
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : tab === 'website' ? (
        <form onSubmit={saveWebsite} className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-6">
          <h2 className="font-heading text-base font-semibold text-[#102A43]">Public Website Content Manager</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="mb-1 block text-xs font-medium">Hero Headline</label><input type="text" value={String(web['hero_headline'] ?? '')} onChange={(e) => setWeb((p) => ({ ...p, hero_headline: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
            <div><label className="mb-1 block text-xs font-medium">Hero Top Label</label><input type="text" value={String(web['hero_badge'] ?? '')} onChange={(e) => setWeb((p) => ({ ...p, hero_badge: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
          </div>
          <div><label className="mb-1 block text-xs font-medium">Hero Subheadline</label><textarea rows={2} value={String(web['hero_subheadline'] ?? '')} onChange={(e) => setWeb((p) => ({ ...p, hero_subheadline: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
          <div><label className="mb-1 block text-xs font-medium">About Us Story</label><textarea rows={3} value={String(web['about_story'] ?? '')} onChange={(e) => setWeb((p) => ({ ...p, about_story: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div><label className="mb-1 block text-xs font-medium">Mission</label><input type="text" value={String(web['mission'] ?? '')} onChange={(e) => setWeb((p) => ({ ...p, mission: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
            <div><label className="mb-1 block text-xs font-medium">Vision</label><input type="text" value={String(web['vision'] ?? '')} onChange={(e) => setWeb((p) => ({ ...p, vision: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
            <div><label className="mb-1 block text-xs font-medium">Values</label><input type="text" value={String(web['values'] ?? '')} onChange={(e) => setWeb((p) => ({ ...p, values: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
          </div>
          <button type="submit" className="min-h-[44px] w-full rounded-lg bg-[#005EB8] px-5 py-2.5 text-sm font-semibold text-white sm:w-auto">Save Website Content</button>
        </form>
      ) : tab === 'staff' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setStaffModalOpen(true)} className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white sm:w-auto">
              <Plus className="h-4 w-4" /> Add Staff Member
            </button>
          </div>
          {/* Mobile Staff Cards */}
          <div className="space-y-3 md:hidden">
            {staffData.users.map((u) => (
              <div key={String(u['id'])} className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#102A43]">{String(u['full_name'])}</p>
                    <p className="truncate text-xs text-[#64748B]">{String(u['email'])}</p>
                    <p className="mt-1 text-[11px] font-semibold uppercase text-[#005EB8]">
                      {String(u['role_key']).replace('_', ' ')}
                    </p>
                  </div>
                  <StatusLabel status={u['is_active'] ? 'Active' : 'Archived'} />
                </div>
                <p className="mt-2 font-mono text-[11px] text-[#64748B]">
                  Last login: {u['last_login_at'] ? String(u['last_login_at']).slice(0, 16) : '—'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 border-t border-[#E2E8F0] pt-3">
                  <button
                    type="button"
                    onClick={() => handleIssueResetCode(Number(u['id']), String(u['email']))}
                    className="min-h-[38px] flex-1 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43]"
                  >
                    Reset Code
                  </button>
                  {u['role_key'] !== 'owner' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await adminFetch(`/api/admin/staff/${String(u['id'])}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ is_active: !u['is_active'] }),
                        });
                        loadTab();
                      }}
                      className="min-h-[38px] flex-1 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43]"
                    >
                      {u['is_active'] ? 'Deactivate' : 'Activate'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {/* Desktop Staff Table */}
          <div className="hidden overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                  <tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Last Login</th><th className="px-4 py-3 text-right">Actions</th></tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {staffData.users.map((u) => (
                    <tr key={String(u['id'])}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#102A43]">{String(u['full_name'])}</div>
                        <div className="text-xs text-[#64748B]">{String(u['email'])}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold uppercase text-[#005EB8]">{String(u['role_key']).replace('_', ' ')}</td>
                      <td className="px-4 py-3"><StatusLabel status={u['is_active'] ? 'Active' : 'Archived'} /></td>
                      <td className="px-4 py-3 font-mono text-xs text-[#64748B]">{u['last_login_at'] ? String(u['last_login_at']).slice(0, 16) : '—'}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-2">
                          <button type="button" onClick={() => handleIssueResetCode(Number(u['id']), String(u['email']))} className="rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium">
                            Reset Code
                          </button>
                          {u['role_key'] !== 'owner' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await adminFetch(`/api/admin/staff/${String(u['id'])}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ is_active: !u['is_active'] }),
                                });
                                loadTab();
                              }}
                              className="rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium"
                            >
                              {u['is_active'] ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Audit Log Cards */}
          <div className="space-y-2.5 md:hidden">
            {logs.map((l) => (
              <div key={String(l['id'])} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono font-semibold text-[#005EB8]">{String(l['action'])}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[#64748B]">{String(l['created_at'])}</span>
                </div>
                <p className="mt-1 font-medium text-[#102A43]">
                  {String(l['user_email'] || 'System')} · <span className="text-[#64748B]">{String(l['entity_type'])} #{String(l['entity_id'])}</span>
                </p>
                {l['details'] ? <p className="mt-1 text-[#64748B]">{String(l['details'])}</p> : null}
              </div>
            ))}
          </div>
          {/* Desktop Audit Log Table */}
          <div className="hidden overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] font-semibold text-[#64748B]">
                  <tr><th className="px-4 py-3">Timestamp</th><th className="px-4 py-3">User</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Entity</th><th className="px-4 py-3">Details</th></tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {logs.map((l) => (
                    <tr key={String(l['id'])}>
                      <td className="px-4 py-2.5 font-mono text-[#64748B]">{String(l['created_at'])}</td>
                      <td className="px-4 py-2.5 font-medium text-[#102A43]">{String(l['user_email'] || 'System')}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#005EB8]">{String(l['action'])}</td>
                      <td className="px-4 py-2.5 text-[#64748B]">{String(l['entity_type'])} #{String(l['entity_id'])}</td>
                      <td className="px-4 py-2.5 text-[#64748B]">{String(l['details'])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <Modal open={staffModalOpen} onClose={() => setStaffModalOpen(false)} title="Create Staff Account" maxWidth="max-w-md">
        <form onSubmit={handleCreateStaff} className="space-y-4">
          <div className="flex items-center gap-2 rounded-lg bg-sky-50 p-3 text-xs text-[#005EB8]">
            <UserCog className="h-4 w-4 shrink-0" /> Staff permissions are strictly enforced server-side by role.
          </div>
          <div><label className="mb-1 block text-xs font-medium">Full Name *</label><input type="text" required value={staffForm.full_name} onChange={(e) => setStaffForm((p) => ({ ...p, full_name: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
          <div><label className="mb-1 block text-xs font-medium">Email *</label><input type="email" required value={staffForm.email} onChange={(e) => setStaffForm((p) => ({ ...p, email: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
          <div>
            <label className="mb-1 block text-xs font-medium">Role *</label>
            <select value={staffForm.role_key} onChange={(e) => setStaffForm((p) => ({ ...p, role_key: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
              <option value="admin">Administrator</option>
              <option value="sales_staff">Sales Staff</option>
              <option value="inventory_staff">Inventory Staff</option>
            </select>
          </div>
          <div><label className="mb-1 block text-xs font-medium">Initial Password (8+ chars) *</label><input type="password" required minLength={8} value={staffForm.password} onChange={(e) => setStaffForm((p) => ({ ...p, password: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" /></div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setStaffModalOpen(false)} className="min-h-[42px] rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm sm:min-h-0">Cancel</button>
            <button type="submit" className="min-h-[42px] rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white sm:min-h-0">Create Staff</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetResult)} onClose={() => setResetResult(null)} title="One-Time Recovery Code Issued" maxWidth="max-w-sm">
        {resetResult && (
          <div className="space-y-3 text-sm">
            <p className="text-[#64748B]">Share this 2-hour single-use recovery code securely with <strong>{resetResult.email}</strong>:</p>
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-3 text-center font-mono text-lg font-bold tracking-widest text-[#005EB8]">
              {resetResult.code}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
