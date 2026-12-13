import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  Kanban,
  List,
  MessageCircle,
  Phone,
  Plus,
  Search,
  UserCheck,
} from 'lucide-react';
import { adminFetch, formatDate } from '../../lib/api.ts';
import type { Lead } from '../../types/index.ts';
import { EmptyState, LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

const PIPELINE_STAGES: Lead['status'][] = [
  'New Lead',
  'Contacted',
  'Interested',
  'Quotation Sent',
  'Negotiation',
  'Converted',
  'Lost',
];

const LEAD_SOURCES = [
  'Website Enquiry',
  'WhatsApp',
  'Phone Call',
  'Direct Visit',
  'Referral',
  'Manual Entry',
  'Other',
];

interface LeadsModuleProps {
  onNotify: (msg: string, isError?: boolean) => void;
  onCreateQuotationForCustomer?: (customerId: number) => void;
}

export const LeadsModule: React.FC<LeadsModuleProps> = ({ onNotify, onCreateQuotationForCustomer }) => {
  const [view, setView] = useState<'table' | 'kanban'>('table');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    customer_name: '',
    organization_name: '',
    phone: '',
    email: '',
    location: '',
    interested_products: '',
    quantity_required: '',
    source: 'Manual Entry',
    priority: 'Medium',
    follow_up_date: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const [detailLead, setDetailLead] = useState<Lead | null>(null);
  const [detailActivities, setDetailActivities] = useState<Array<Record<string, unknown>>>([]);
  const [activityNote, setActivityNote] = useState('');
  const [followupDate, setFollowupDate] = useState('');
  const [followupNote, setFollowupNote] = useState('');

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: view === 'kanban' ? '100' : '25',
      });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (sourceFilter) params.set('source', sourceFilter);
      const res = await adminFetch<{ leads: Lead[]; total: number }>(`/api/admin/leads?${params.toString()}`);
      setLeads(res.leads);
      setTotal(res.total);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load leads', true);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, sourceFilter, view, onNotify]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const openLeadDetail = async (leadId: number) => {
    try {
      const res = await adminFetch<{ lead: Lead; activities: Array<Record<string, unknown>> }>(`/api/admin/leads/${leadId}`);
      setDetailLead(res.lead);
      setDetailActivities(res.activities);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load lead details', true);
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await adminFetch('/api/admin/leads', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          follow_up_date: form.follow_up_date || null,
        }),
      });
      onNotify('Lead added to pipeline');
      setAddOpen(false);
      setForm({
        customer_name: '',
        organization_name: '',
        phone: '',
        email: '',
        location: '',
        interested_products: '',
        quantity_required: '',
        source: 'Manual Entry',
        priority: 'Medium',
        follow_up_date: '',
        notes: '',
      });
      loadLeads();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create lead', true);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (leadId: number, status: Lead['status']) => {
    try {
      await adminFetch(`/api/admin/leads/${leadId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onNotify(`Lead moved to ${status}`);
      loadLeads();
      if (detailLead?.id === leadId) openLeadDetail(leadId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status', true);
    }
  };

  const handleConvertToCustomer = async (leadId: number) => {
    try {
      const res = await adminFetch<{ customer: { id: number; customer_code: string; name: string }; alreadyConverted: boolean }>(
        `/api/admin/leads/${leadId}/convert`,
        { method: 'POST', body: JSON.stringify({ customer_type: 'Hospital' }) },
      );
      onNotify(
        res.alreadyConverted
          ? `Already linked to ${res.customer.customer_code}`
          : `Converted to customer ${res.customer.customer_code}`,
      );
      loadLeads();
      openLeadDetail(leadId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Conversion failed', true);
    }
  };

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailLead || !activityNote.trim()) return;
    try {
      await adminFetch(`/api/admin/leads/${detailLead.id}/activities`, {
        method: 'POST',
        body: JSON.stringify({ action: 'Internal Note', details: activityNote }),
      });
      setActivityNote('');
      openLeadDetail(detailLead.id);
      onNotify('Activity logged');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add activity', true);
    }
  };

  const handleScheduleFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailLead || !followupDate) return;
    try {
      await adminFetch('/api/admin/followups', {
        method: 'POST',
        body: JSON.stringify({
          lead_id: detailLead.id,
          scheduled_at: followupDate,
          notes: followupNote,
        }),
      });
      setFollowupDate('');
      setFollowupNote('');
      openLeadDetail(detailLead.id);
      loadLeads();
      onNotify('Follow-up scheduled');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to schedule follow-up', true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Lead Management CRM</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Track website enquiries, calls, and WhatsApp leads from initial contact to customer conversion.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="flex rounded-lg border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() => setView('table')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                view === 'table' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setView('kanban')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                view === 'kanban' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              Pipeline
            </button>
          </div>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#004c96]"
          >
            <Plus className="h-4 w-4" />
            Add Lead
          </button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:flex-row sm:flex-wrap sm:gap-3 sm:p-4">
        <div className="relative flex-1 min-w-0 sm:min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search lead ID, name, phone, hospital, or products..."
            className="w-full rounded-lg border border-[#E2E8F0] py-2 pl-9 pr-3 text-sm focus:border-[#005EB8] focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:gap-3">
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#102A43] sm:w-auto"
          >
            <option value="">All Stages</option>
            {PIPELINE_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select
            value={sourceFilter}
            onChange={(e) => {
              setPage(1);
              setSourceFilter(e.target.value);
            }}
            className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#102A43] sm:w-auto"
          >
            <option value="">All Sources</option>
            {LEAD_SOURCES.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingPanel label="Loading lead pipeline..." />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={<UserCheck className="h-6 w-6" />}
          title="No leads found"
          description="Website quotation enquiries and manual leads will appear here automatically."
          action={
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
            >
              Add First Lead
            </button>
          }
        />
      ) : view === 'kanban' ? (
        <div className="scrollbar-transparent -mx-3.5 flex gap-3 overflow-x-auto px-3.5 pb-4 sm:mx-0 sm:gap-4 sm:px-0">
          {PIPELINE_STAGES.map((stage) => {
            const stageLeads = leads.filter((l) => l.status === stage);
            return (
              <div key={stage} className="w-[82vw] max-w-[300px] sm:w-72 shrink-0 rounded-xl border border-[#E2E8F0] bg-white p-3">
                <div className="mb-3 flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                  <h3 className="font-heading text-xs font-bold uppercase tracking-wider text-[#102A43]">{stage}</h3>
                  <span className="font-mono text-xs font-semibold text-[#64748B] tabular-nums">{stageLeads.length}</span>
                </div>
                <div className="space-y-2.5">
                  {stageLeads.map((l) => (
                    <div
                      key={l.id}
                      onClick={() => openLeadDetail(l.id)}
                      className="cursor-pointer rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-3 hover:border-[#005EB8]"
                    >
                      <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                        <span className="font-mono">{l.lead_code}</span>
                        <span>{l.priority}</span>
                      </div>
                      <p className="mt-1 font-heading text-sm font-semibold text-[#102A43]">{l.customer_name}</p>
                      {l.organization_name && <p className="text-xs text-[#64748B]">{l.organization_name}</p>}
                      <p className="mt-1.5 line-clamp-2 text-xs text-[#64748B]">{l.interested_products || 'General Enquiry'}</p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {/* Mobile Card List */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {leads.map((lead) => (
              <div key={lead.id} className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[11px] font-semibold text-[#005EB8]">{lead.lead_code}</span>
                    <button
                      type="button"
                      onClick={() => openLeadDetail(lead.id)}
                      className="mt-0.5 block text-left font-heading text-base font-semibold text-[#102A43]"
                    >
                      {lead.customer_name}
                    </button>
                    <p className="text-xs text-[#64748B]">
                      {lead.organization_name ? `${lead.organization_name} · ` : ''}
                      {lead.phone}
                    </p>
                  </div>
                  <StatusLabel status={lead.status} />
                </div>
                {(lead.interested_products || lead.quantity_required) && (
                  <p className="text-xs text-[#102A43]">
                    {lead.interested_products || '—'}
                    {lead.quantity_required ? ` · Qty: ${lead.quantity_required}` : ''}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                  <span>{lead.source}</span>
                  <span>Follow-up: {lead.follow_up_date ? formatDate(lead.follow_up_date) : '—'}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    value={lead.status}
                    onChange={(e) => handleStatusChange(lead.id, e.target.value as Lead['status'])}
                    className="min-h-[38px] flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] px-2.5 py-1.5 text-xs font-medium text-[#102A43]"
                  >
                    {PIPELINE_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => openLeadDetail(lead.id)}
                    className="min-h-[38px] rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43]"
                  >
                    Manage
                  </button>
                  {!lead.converted_customer_id && (
                    <button
                      type="button"
                      onClick={() => handleConvertToCustomer(lead.id)}
                      className="min-h-[38px] rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Convert
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Tablet & Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Lead ID</th>
                  <th className="px-4 py-3">Customer / Organization</th>
                  <th className="px-4 py-3">Requirements</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3">Follow-up</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-[#F8FBFD]">
                    <td className="px-4 py-3 font-mono text-xs text-[#005EB8]">{lead.lead_code}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openLeadDetail(lead.id)}
                        className="text-left font-semibold text-[#102A43] hover:text-[#005EB8]"
                      >
                        {lead.customer_name}
                      </button>
                      <div className="text-xs text-[#64748B]">
                        {lead.organization_name ? `${lead.organization_name} · ` : ''}
                        {lead.phone}
                      </div>
                    </td>
                    <td className="max-w-xs px-4 py-3 text-xs text-[#64748B]">
                      <div className="truncate font-medium text-[#102A43]">{lead.interested_products || '—'}</div>
                      {lead.quantity_required && <div>Qty: {lead.quantity_required}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">{lead.source}</td>
                    <td className="px-4 py-3">
                      <select
                        value={lead.status}
                        onChange={(e) => handleStatusChange(lead.id, e.target.value as Lead['status'])}
                        className="rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-xs font-medium text-[#102A43]"
                      >
                        {PIPELINE_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-[#64748B]">
                      {lead.follow_up_date ? formatDate(lead.follow_up_date) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openLeadDetail(lead.id)}
                          className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#102A43] hover:bg-white"
                        >
                          Manage
                        </button>
                        {!lead.converted_customer_id && (
                          <button
                            type="button"
                            onClick={() => handleConvertToCustomer(lead.id)}
                            className="rounded-md bg-[#005EB8] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#004c96]"
                          >
                            Convert
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > 25 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-3 text-xs text-[#64748B]">
              <span>Showing page {page} of {Math.ceil(total / 25)} ({total} leads)</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="min-h-[36px] rounded border border-[#E2E8F0] px-3 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page * 25 >= total}
                  onClick={() => setPage((p) => p + 1)}
                  className="min-h-[36px] rounded border border-[#E2E8F0] px-3 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add Lead Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add New Lead" maxWidth="max-w-xl">
        <form onSubmit={handleCreateLead} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Customer Name *</label>
              <input
                type="text"
                required
                value={form.customer_name}
                onChange={(e) => setForm((p) => ({ ...p, customer_name: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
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
              <label className="mb-1 block text-xs font-medium">Business / Hospital / Clinic</label>
              <input
                type="text"
                value={form.organization_name}
                onChange={(e) => setForm((p) => ({ ...p, organization_name: e.target.value }))}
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
              <label className="mb-1 block text-xs font-medium">Lead Source</label>
              <select
                value={form.source}
                onChange={(e) => setForm((p) => ({ ...p, source: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Priority</label>
              <select
                value={form.priority}
                onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                {['Low', 'Medium', 'High', 'Urgent'].map((pr) => (
                  <option key={pr} value={pr}>{pr}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Interested Products</label>
              <input
                type="text"
                value={form.interested_products}
                onChange={(e) => setForm((p) => ({ ...p, interested_products: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Quantity Required</label>
              <input
                type="text"
                value={form.quantity_required}
                onChange={(e) => setForm((p) => ({ ...p, quantity_required: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Location / City</label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Follow-up Date</label>
              <input
                type="date"
                value={form.follow_up_date}
                onChange={(e) => setForm((p) => ({ ...p, follow_up_date: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Lead'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Lead Detail Modal */}
      <Modal
        open={Boolean(detailLead)}
        onClose={() => setDetailLead(null)}
        title={detailLead ? `${detailLead.customer_name} (${detailLead.lead_code})` : ''}
        subtitle={detailLead ? `${detailLead.organization_name || 'Individual'} · Source: ${detailLead.source}` : ''}
        maxWidth="max-w-3xl"
      >
        {detailLead && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FBFD] p-4">
              <div className="space-y-1 text-sm">
                <p>
                  <strong className="text-[#102A43]">Phone:</strong> {detailLead.phone}
                  {detailLead.email && ` · ${detailLead.email}`}
                </p>
                <p className="text-xs text-[#64748B]">
                  Requirement: <strong className="text-[#102A43]">{detailLead.interested_products || '—'}</strong>
                  {detailLead.quantity_required && ` (Qty: ${detailLead.quantity_required})`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`tel:${detailLead.phone}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium"
                >
                  <Phone className="h-3.5 w-3.5 text-[#005EB8]" /> Call
                </a>
                <a
                  href={`https://wa.me/${detailLead.phone.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Hello ${detailLead.customer_name}, thank you for contacting DECCAN ENTERPRISES regarding ${detailLead.interested_products || 'surgical supplies'}.`,
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </a>
                {detailLead.converted_customer_id ? (
                  onCreateQuotationForCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        const cid = detailLead.converted_customer_id!;
                        setDetailLead(null);
                        onCreateQuotationForCustomer(cid);
                      }}
                      className="rounded-lg bg-[#00C853] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Create Quotation
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => handleConvertToCustomer(detailLead.id)}
                    className="rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Convert to Customer
                  </button>
                )}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <form onSubmit={handleAddActivity} className="space-y-2 rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  Log Note / Activity
                </h4>
                <textarea
                  rows={2}
                  value={activityNote}
                  onChange={(e) => setActivityNote(e.target.value)}
                  placeholder="Record call outcome, customer requirements, or pricing discussion..."
                  className="w-full rounded-lg border border-[#E2E8F0] p-2 text-sm"
                />
                <button type="submit" className="rounded-lg bg-[#102A43] px-3 py-1.5 text-xs font-semibold text-white">
                  Add Activity Note
                </button>
              </form>

              <form onSubmit={handleScheduleFollowup} className="space-y-2 rounded-xl border border-[#E2E8F0] p-4">
                <h4 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  Schedule Follow-up
                </h4>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="date"
                    required
                    value={followupDate}
                    onChange={(e) => setFollowupDate(e.target.value)}
                    className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-sm sm:w-auto"
                  />
                  <input
                    type="text"
                    value={followupNote}
                    onChange={(e) => setFollowupNote(e.target.value)}
                    placeholder="Reminder note"
                    className="w-full flex-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Schedule Follow-up
                </button>
              </form>
            </div>

            <div>
              <h4 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Activity Timeline
              </h4>
              <div className="mt-3 space-y-2.5">
                {detailActivities.map((act) => (
                  <div key={String(act['id'])} className="flex items-start justify-between border-b border-[#E2E8F0] pb-2 text-xs">
                    <div>
                      <span className="font-semibold text-[#102A43]">{String(act['action'])}</span>
                      <p className="mt-0.5 text-[#64748B]">{String(act['details'])}</p>
                    </div>
                    <span className="font-mono text-[#94A3B8]">{String(act['created_at']).slice(0, 16)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
