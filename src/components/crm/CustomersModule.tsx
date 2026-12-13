import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Download,
  Edit3,
  Plus,
  RotateCcw,
  Search,
  Upload,
  Users,
} from 'lucide-react';
import { adminFetch, downloadCSV, formatDate, formatINR, parseCSVText } from '../../lib/api.ts';
import type { Customer } from '../../types/index.ts';
import { ConfirmDialog, EmptyState, LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

const CUSTOMER_TYPES = [
  'Hospital',
  'Clinic',
  'Doctor',
  'Medical Store',
  'Healthcare Institution',
  'Distributor',
  'Other',
];

interface CustomersModuleProps {
  onNotify: (msg: string, isError?: boolean) => void;
  onCreateQuotationForCustomer?: (customerId: number) => void;
}

export const CustomersModule: React.FC<CustomersModuleProps> = ({ onNotify, onCreateQuotationForCustomer }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({
    name: '',
    organization_name: '',
    customer_type: 'Hospital',
    phone: '',
    email: '',
    gstin: '',
    billing_address: '',
    shipping_address: '',
    city: '',
    state: 'Maharashtra',
    pin_code: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const [profileData, setProfileData] = useState<{
    customer: Customer;
    outstandingBalance: number;
    orders: Array<Record<string, unknown>>;
    quotations: Array<Record<string, unknown>>;
    invoices: Array<Record<string, unknown>>;
    payments: Array<Record<string, unknown>>;
    enquiries: Array<Record<string, unknown>>;
    communications: Array<Record<string, unknown>>;
  } | null>(null);

  const [archiveTarget, setArchiveTarget] = useState<Customer | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (typeFilter) params.set('type', typeFilter);
      if (showArchived) params.set('archived', '1');
      const res = await adminFetch<{ customers: Customer[] }>(`/api/admin/customers?${params.toString()}`);
      setCustomers(res.customers);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load customers', true);
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter, showArchived, onNotify]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      organization_name: '',
      customer_type: 'Hospital',
      phone: '',
      email: '',
      gstin: '',
      billing_address: '',
      shipping_address: '',
      city: '',
      state: 'Maharashtra',
      pin_code: '',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({
      name: c.name,
      organization_name: c.organization_name,
      customer_type: c.customer_type,
      phone: c.phone,
      email: c.email,
      gstin: c.gstin,
      billing_address: c.billing_address,
      shipping_address: c.shipping_address,
      city: c.city,
      state: c.state,
      pin_code: c.pin_code,
      notes: c.notes,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await adminFetch(`/api/admin/customers/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        onNotify('Customer updated');
      } else {
        await adminFetch('/api/admin/customers', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onNotify('Customer added');
      }
      setFormOpen(false);
      loadCustomers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save customer', true);
    } finally {
      setSaving(false);
    }
  };

  const openProfile = async (id: number) => {
    try {
      const res = await adminFetch<NonNullable<typeof profileData>>(`/api/admin/customers/${id}`);
      setProfileData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load customer profile', true);
    }
  };

  const handleArchiveToggle = async () => {
    if (!archiveTarget) return;
    try {
      await adminFetch(`/api/admin/customers/${archiveTarget.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: !showArchived }),
      });
      onNotify(showArchived ? 'Customer restored' : 'Customer archived');
      setArchiveTarget(null);
      loadCustomers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed', true);
    }
  };

  const handleExportCSV = () => {
    downloadCSV(
      'deccan_customers',
      ['Code', 'Name', 'Organization', 'Type', 'Phone', 'Email', 'GSTIN', 'City', 'State', 'Outstanding'],
      customers.map((c) => [
        c.customer_code,
        c.name,
        c.organization_name,
        c.customer_type,
        c.phone,
        c.email,
        c.gstin,
        c.city,
        c.state,
        Number(c.outstanding_balance ?? 0),
      ]),
    );
  };

  const handleImportCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const rows = parseCSVText(text);
    if (!rows.length) {
      onNotify('CSV must include a header row and at least one customer row', true);
      return;
    }
    try {
      const res = await adminFetch<{ imported: number; skipped: number }>('/api/admin/customers/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      onNotify(`Imported ${res.imported} customers (${res.skipped} skipped/duplicate)`);
      loadCustomers();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Import failed', true);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Customer Management</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Hospitals, clinics, doctors, medical stores, and distributors with full order & payment ledgers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#102A43] hover:bg-[#F8FBFD]">
            <Upload className="h-3.5 w-3.5" />
            Import CSV
            <input type="file" accept=".csv" onChange={handleImportCSV} className="hidden" />
          </label>
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#102A43] hover:bg-[#F8FBFD]"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#004c96]"
          >
            <Plus className="h-4 w-4" />
            Add Customer
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 sm:p-4">
        <div className="relative flex-1 min-w-0 sm:min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer code, name, hospital, phone, or city..."
            className="w-full rounded-lg border border-[#E2E8F0] py-2 pl-9 pr-3 text-sm focus:border-[#005EB8] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm sm:flex-none"
          >
            <option value="">All Customer Types</option>
            {CUSTOMER_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={`min-h-[38px] rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap ${
              showArchived ? 'border-[#005EB8] bg-sky-50 text-[#005EB8]' : 'border-[#E2E8F0] bg-white text-[#64748B]'
            }`}
          >
            {showArchived ? 'Viewing Archived' : 'Show Archived'}
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingPanel label="Loading customer directory..." />
      ) : customers.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={showArchived ? 'No archived customers' : 'No customers yet'}
          description="Add a customer manually or convert an active lead from the Lead Pipeline."
          action={
            !showArchived && (
              <button
                type="button"
                onClick={openAdd}
                className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
              >
                Add First Customer
              </button>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {/* Mobile Cards */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {customers.map((c) => (
              <div key={c.id} className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] font-semibold text-[#005EB8]">{c.customer_code}</span>
                    <button
                      type="button"
                      onClick={() => openProfile(c.id)}
                      className="mt-0.5 block text-left font-heading text-base font-semibold text-[#102A43]"
                    >
                      {c.name}
                    </button>
                    <p className="text-xs text-[#64748B]">
                      {c.organization_name || c.customer_type}
                      {c.city ? ` · ${c.city}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] text-[#64748B]">Balance</p>
                    <p className="font-mono text-sm font-bold text-[#102A43] tabular-nums">
                      {formatINR(c.outstanding_balance ?? 0)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                  <span>{c.phone}{c.email ? ` · ${c.email}` : ''}</span>
                  <span className="font-mono tabular-nums">{c.order_count ?? 0} orders</span>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openProfile(c.id)}
                    className="min-h-[38px] flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] px-3 py-1.5 text-xs font-semibold text-[#102A43]"
                  >
                    View 360° Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    aria-label="Edit customer"
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B]"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setArchiveTarget(c)}
                    aria-label={showArchived ? 'Restore customer' : 'Archive customer'}
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B]"
                  >
                    {showArchived ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Tablet & Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Customer ID</th>
                  <th className="px-4 py-3">Name / Organization</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F8FBFD]">
                    <td className="px-4 py-3 font-mono text-xs text-[#005EB8]">{c.customer_code}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openProfile(c.id)}
                        className="text-left font-semibold text-[#102A43] hover:text-[#005EB8]"
                      >
                        {c.name}
                      </button>
                      {c.organization_name && <div className="text-xs text-[#64748B]">{c.organization_name}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">{c.customer_type}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-[#102A43]">{c.phone}</div>
                      {c.email && <div className="text-[#64748B]">{c.email}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">{c.city || '—'}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{c.order_count ?? 0}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-[#102A43]">
                      {formatINR(c.outstanding_balance ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openProfile(c.id)}
                          className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium hover:bg-white"
                        >
                          Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          aria-label="Edit customer"
                          className="rounded-md border border-[#E2E8F0] p-1.5 text-[#64748B] hover:text-[#005EB8]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(c)}
                          aria-label={showArchived ? 'Restore customer' : 'Archive customer'}
                          className="rounded-md border border-[#E2E8F0] p-1.5 text-[#64748B] hover:text-[#EF4444]"
                        >
                          {showArchived ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add/Edit Customer Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit Customer (${editing.customer_code})` : 'Add New Customer'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Contact / Customer Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Organization / Hospital / Store</label>
              <input
                type="text"
                value={form.organization_name}
                onChange={(e) => setForm((p) => ({ ...p, organization_name: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Customer Type</label>
              <select
                value={form.customer_type}
                onChange={(e) => setForm((p) => ({ ...p, customer_type: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                {CUSTOMER_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Phone Number *</label>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">GSTIN (Optional)</label>
              <input
                type="text"
                value={form.gstin}
                onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                placeholder="27XXXXXXXXXXXXX"
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Billing Address</label>
              <textarea
                rows={2}
                value={form.billing_address}
                onChange={(e) => setForm((p) => ({ ...p, billing_address: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Shipping Address</label>
              <textarea
                rows={2}
                value={form.shipping_address}
                onChange={(e) => setForm((p) => ({ ...p, shipping_address: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">City</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">State</label>
              <input
                type="text"
                value={form.state}
                onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">PIN Code</label>
              <input
                type="text"
                value={form.pin_code}
                onChange={(e) => setForm((p) => ({ ...p, pin_code: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Customer Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setFormOpen(false)} className="min-h-[42px] rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm sm:min-h-0">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:min-h-0"
            >
              {saving ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer 360° Profile Modal */}
      <Modal
        open={Boolean(profileData)}
        onClose={() => setProfileData(null)}
        title={profileData ? `${profileData.customer.name} (${profileData.customer.customer_code})` : ''}
        subtitle={profileData ? `${profileData.customer.organization_name || profileData.customer.customer_type} · Registered ${formatDate(profileData.customer.created_at)}` : ''}
        maxWidth="max-w-4xl"
      >
        {profileData && (
          <div className="space-y-6">
            <div className="grid gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FBFD] p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-[#64748B]">Contact & GSTIN</p>
                <p className="mt-1 text-sm font-semibold text-[#102A43]">{profileData.customer.phone}</p>
                <p className="text-xs text-[#64748B]">{profileData.customer.email || 'No email'}</p>
                {profileData.customer.gstin && (
                  <p className="mt-1 font-mono text-xs text-[#005EB8]">GSTIN: {profileData.customer.gstin}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-[#64748B]">Billing Address</p>
                <p className="mt-1 text-xs leading-relaxed text-[#102A43]">
                  {profileData.customer.billing_address || '—'}
                  {profileData.customer.city && `, ${profileData.customer.city}`}
                  {profileData.customer.pin_code && ` - ${profileData.customer.pin_code}`}
                </p>
              </div>
              <div className="flex flex-col justify-between sm:items-end">
                <div className="sm:text-right">
                  <p className="text-xs text-[#64748B]">Outstanding Balance</p>
                  <p className="mt-1 font-heading text-xl font-bold text-[#EF4444] tabular-nums">
                    {formatINR(profileData.outstandingBalance)}
                  </p>
                </div>
                {onCreateQuotationForCustomer && (
                  <button
                    type="button"
                    onClick={() => {
                      const cid = profileData.customer.id;
                      setProfileData(null);
                      onCreateQuotationForCustomer(cid);
                    }}
                    className="mt-2 min-h-[38px] rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    New Quotation
                  </button>
                )}
              </div>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div className="rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-heading text-sm font-semibold text-[#102A43]">
                  Sales Orders ({profileData.orders.length})
                </h4>
                <div className="mt-3 space-y-2 text-xs">
                  {profileData.orders.length === 0 ? (
                    <p className="text-[#94A3B8]">No orders yet.</p>
                  ) : (
                    profileData.orders.map((o) => (
                      <div key={String(o['id'])} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                        <div>
                          <span className="font-mono font-semibold text-[#005EB8]">{String(o['order_number'])}</span>
                          <span className="ml-2 text-[#64748B]">{formatDate(String(o['order_date']))}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold">{formatINR(Number(o['total_amount']))}</span>
                          <StatusLabel status={String(o['status'])} />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-heading text-sm font-semibold text-[#102A43]">
                  Invoices & Payments ({profileData.invoices.length} / {profileData.payments.length})
                </h4>
                <div className="mt-3 space-y-2 text-xs">
                  {profileData.invoices.length === 0 ? (
                    <p className="text-[#94A3B8]">No invoices issued yet.</p>
                  ) : (
                    profileData.invoices.map((inv) => (
                      <div key={String(inv['id'])} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                        <div>
                          <span className="font-mono font-semibold text-[#102A43]">{String(inv['invoice_number'])}</span>
                          <span className="ml-2 text-[#64748B]">Due: {formatINR(Number(inv['outstanding_amount']))}</span>
                        </div>
                        <StatusLabel status={String(inv['status'])} />
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-heading text-sm font-semibold text-[#102A43]">
                  Quotations ({profileData.quotations.length})
                </h4>
                <div className="mt-3 space-y-2 text-xs">
                  {profileData.quotations.length === 0 ? (
                    <p className="text-[#94A3B8]">No quotations yet.</p>
                  ) : (
                    profileData.quotations.map((q) => (
                      <div key={String(q['id'])} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                        <span className="font-mono font-semibold">{String(q['quotation_number'])}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono">{formatINR(Number(q['grand_total']))}</span>
                          <StatusLabel status={String(q['status'])} />
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-heading text-sm font-semibold text-[#102A43]">
                  Enquiry & Communication History
                </h4>
                <div className="mt-3 space-y-2 text-xs">
                  {profileData.enquiries.length === 0 && profileData.communications.length === 0 ? (
                    <p className="text-[#94A3B8]">No communication records logged.</p>
                  ) : (
                    <>
                      {profileData.enquiries.map((eq) => (
                        <div key={`eq-${String(eq['id'])}`} className="border-b border-[#E2E8F0] pb-2">
                          <span className="font-mono text-[#005EB8]">{String(eq['lead_code'])}</span> · {String(eq['interested_products'])}
                        </div>
                      ))}
                      {profileData.communications.map((cm) => (
                        <div key={`cm-${String(cm['id'])}`} className="border-b border-[#E2E8F0] pb-2">
                          <span className="font-semibold">{String(cm['channel'])}:</span> {String(cm['summary'])}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleArchiveToggle}
        title={showArchived ? 'Restore Customer' : 'Archive Customer'}
        message={`Are you sure you want to ${showArchived ? 'restore' : 'archive'} ${archiveTarget?.name}? Historical invoices and orders remain preserved.`}
        confirmLabel={showArchived ? 'Restore' : 'Archive'}
        danger={!showArchived}
      />
    </div>
  );
};
