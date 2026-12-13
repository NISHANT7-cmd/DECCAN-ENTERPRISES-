import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CalendarClock, Check, CheckSquare, MessageCircle, MessageSquare, Phone, Plus } from 'lucide-react';
import { adminFetch, formatDate } from '../../lib/api.ts';
import type { Customer, Lead, NotificationItem } from '../../types/index.ts';
import { EmptyState, LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

interface OperationsModuleProps {
  initialTab?: 'tasks' | 'followups' | 'communications' | 'notifications';
  onNotify: (msg: string, isError?: boolean) => void;
  onNotificationsChanged?: () => void;
}

export const OperationsModule: React.FC<OperationsModuleProps> = ({
  initialTab = 'tasks',
  onNotify,
  onNotificationsChanged,
}) => {
  const [tab, setTab] = useState<'tasks' | 'followups' | 'communications' | 'notifications'>(initialTab);
  const [tasks, setTasks] = useState<Array<Record<string, unknown>>>([]);
  const [followups, setFollowups] = useState<Array<Record<string, unknown>>>([]);
  const [communications, setCommunications] = useState<Array<Record<string, unknown>>>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);

  const [taskOpen, setTaskOpen] = useState(false);
  const [taskForm, setTaskForm] = useState({ title: '', priority: 'Medium', due_date: '', customer_id: '', lead_id: '', description: '' });

  const [commOpen, setCommOpen] = useState(false);
  const [commForm, setCommForm] = useState({ customer_id: '', lead_id: '', channel: 'Phone Call', direction: 'Outbound', subject: '', summary: '' });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, fRes, cRes, nRes, custRes, leadRes] = await Promise.allSettled([
        adminFetch<{ tasks: Array<Record<string, unknown>> }>('/api/admin/tasks'),
        adminFetch<{ followups: Array<Record<string, unknown>> }>('/api/admin/followups'),
        adminFetch<{ communications: Array<Record<string, unknown>> }>('/api/admin/communications'),
        adminFetch<{ notifications: NotificationItem[] }>('/api/admin/notifications'),
        adminFetch<{ customers: Customer[] }>('/api/admin/customers'),
        adminFetch<{ leads: Lead[] }>('/api/admin/leads?limit=100'),
      ]);
      if (tRes.status === 'fulfilled') setTasks(tRes.value.tasks);
      if (fRes.status === 'fulfilled') setFollowups(fRes.value.followups);
      if (cRes.status === 'fulfilled') setCommunications(cRes.value.communications);
      if (nRes.status === 'fulfilled') setNotifications(nRes.value.notifications);
      if (custRes.status === 'fulfilled') setCustomers(custRes.value.customers);
      if (leadRes.status === 'fulfilled') setLeads(leadRes.value.leads);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load operations', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/tasks', { method: 'POST', body: JSON.stringify(taskForm) });
      onNotify('Task created');
      setTaskOpen(false);
      setTaskForm({ title: '', priority: 'Medium', due_date: '', customer_id: '', lead_id: '', description: '' });
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create task', true);
    }
  };

  const handleTaskStatus = async (id: number, status: string) => {
    await adminFetch(`/api/admin/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    loadAll();
  };

  const handleCompleteFollowup = async (id: number) => {
    await adminFetch(`/api/admin/followups/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Completed' }) });
    onNotify('Follow-up marked completed');
    loadAll();
  };

  const handleCreateComm = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/communications', { method: 'POST', body: JSON.stringify(commForm) });
      onNotify('Communication logged');
      setCommOpen(false);
      setCommForm({ customer_id: '', lead_id: '', channel: 'Phone Call', direction: 'Outbound', subject: '', summary: '' });
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to log communication', true);
    }
  };

  const markRead = async (id: number) => {
    await adminFetch(`/api/admin/notifications/${id}/read`, { method: 'POST' });
    loadAll();
    onNotificationsChanged?.();
  };

  const markAllRead = async () => {
    await adminFetch('/api/admin/notifications/read-all', { method: 'POST' });
    loadAll();
    onNotificationsChanged?.();
  };

  if (loading) return <LoadingPanel label="Loading tasks, follow-ups, and notifications..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Operations, Follow-ups & Alerts</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">Coordinate internal tasks, scheduled follow-ups, call/WhatsApp logs, and live alerts.</p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="scrollbar-transparent flex max-w-full items-center overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white p-1">
            {([
              ['tasks', `Tasks (${tasks.length})`],
              ['followups', `Follow-ups (${followups.length})`],
              ['communications', `Communications (${communications.length})`],
              ['notifications', `Notifications (${notifications.filter((n) => !n.is_read).length})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${
                  tab === key ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'tasks' && (
            <button type="button" onClick={() => setTaskOpen(true)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#005EB8] px-3.5 py-2 text-xs font-semibold text-white">
              <Plus className="h-4 w-4" /> New Task
            </button>
          )}
          {tab === 'communications' && (
            <button type="button" onClick={() => setCommOpen(true)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#005EB8] px-3.5 py-2 text-xs font-semibold text-white">
              <Plus className="h-4 w-4" /> Log Interaction
            </button>
          )}
          {tab === 'notifications' && notifications.some((n) => !n.is_read) && (
            <button type="button" onClick={markAllRead} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#102A43]">
              <Check className="h-4 w-4 text-[#00C853]" /> Mark All Read
            </button>
          )}
        </div>
      </div>

      {tab === 'tasks' && (
        tasks.length === 0 ? (
          <EmptyState icon={<CheckSquare className="h-6 w-6" />} title="No tasks assigned" description="Create tasks or auto-restock reminders." />
        ) : (
          <div className="space-y-2.5">
            {tasks.map((t) => (
              <div key={String(t['id'])} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-heading text-sm font-semibold text-[#102A43]">{String(t['title'])}</span>
                    <span className="text-xs text-[#64748B]">· {String(t['priority'])}</span>
                  </div>
                  {t['description'] ? <p className="mt-0.5 text-xs text-[#64748B]">{String(t['description'])}</p> : null}
                  <p className="mt-1 text-[11px] text-[#94A3B8]">
                    Due: {formatDate(String(t['due_date']))}
                    {t['customer_name'] ? ` · Customer: ${String(t['customer_name'])}` : ''}
                    {t['lead_name'] ? ` · Lead: ${String(t['lead_name'])}` : ''}
                  </p>
                </div>
                <select
                  value={String(t['status'])}
                  onChange={(e) => handleTaskStatus(Number(t['id']), e.target.value)}
                  className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  {['Pending', 'In Progress', 'Completed', 'Overdue'].map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'followups' && (
        followups.length === 0 ? (
          <EmptyState icon={<CalendarClock className="h-6 w-6" />} title="No scheduled follow-ups" description="Schedule follow-ups directly from any Lead or Customer record." />
        ) : (
          <div className="space-y-2.5">
            {followups.map((f) => {
              const phone = String(f['lead_phone'] || f['customer_phone'] || '');
              return (
                <div key={String(f['id'])} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <div>
                    <p className="font-heading text-sm font-semibold text-[#102A43]">
                      {String(f['lead_name'] || f['customer_name'] || 'Contact')}
                      <span className="ml-2 font-mono text-xs text-[#005EB8]">{String(f['lead_code'] || f['customer_code'] || '')}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-[#64748B]">{String(f['notes'] || 'Scheduled follow-up')} · Due {formatDate(String(f['scheduled_at']))}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {phone && (
                      <>
                        <a href={`tel:${phone}`} className="rounded-lg border border-[#E2E8F0] p-2 text-[#005EB8]" title="Call"><Phone className="h-3.5 w-3.5" /></a>
                        <a href={`https://wa.me/${phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-emerald-700" title="WhatsApp"><MessageCircle className="h-3.5 w-3.5" /></a>
                      </>
                    )}
                    <StatusLabel status={String(f['status'])} />
                    {f['status'] !== 'Completed' && (
                      <button type="button" onClick={() => handleCompleteFollowup(Number(f['id']))} className="rounded-lg bg-[#00C853] px-3 py-1.5 text-xs font-semibold text-white">
                        Complete
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'communications' && (
        communications.length === 0 ? (
          <EmptyState icon={<MessageSquare className="h-6 w-6" />} title="No communication history yet" description="Log customer calls, WhatsApp chats, emails, and hospital visits." />
        ) : (
          <div className="space-y-2.5">
            {communications.map((cm) => (
              <div key={String(cm['id'])} className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <span className="font-semibold text-[#005EB8]">{String(cm['channel'])} · {String(cm['direction'])}</span>
                  <span className="font-mono">{String(cm['communicated_at']).slice(0, 16)}</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-[#102A43]">{String(cm['customer_name'] || cm['lead_name'] || 'General')}{cm['subject'] ? ` — ${String(cm['subject'])}` : ''}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#64748B]">{String(cm['summary'])}</p>
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'notifications' && (
        notifications.length === 0 ? (
          <EmptyState icon={<Bell className="h-6 w-6" />} title="No notifications yet" description="Alerts for enquiries, orders, accepted quotations, and low stock appear here." />
        ) : (
          <div className="space-y-2.5">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`flex items-start justify-between gap-4 rounded-xl border p-4 ${
                  n.is_read ? 'border-[#E2E8F0] bg-white' : 'border-[#005EB8]/40 bg-sky-50/40'
                }`}
              >
                <div>
                  <p className="font-heading text-sm font-semibold text-[#102A43]">{n.title}</p>
                  <p className="mt-0.5 text-xs text-[#64748B]">{n.message}</p>
                  <p className="mt-1 font-mono text-[11px] text-[#94A3B8]">{n.created_at}</p>
                </div>
                {!n.is_read && (
                  <button type="button" onClick={() => markRead(n.id)} className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1 text-xs font-medium text-[#005EB8]">
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      )}

      <Modal open={taskOpen} onClose={() => setTaskOpen(false)} title="Create Task" maxWidth="max-w-md">
        <form onSubmit={handleCreateTask} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Title *</label>
            <input type="text" required value={taskForm.title} onChange={(e) => setTaskForm((p) => ({ ...p, title: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Priority</label>
              <select value={taskForm.priority} onChange={(e) => setTaskForm((p) => ({ ...p, priority: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="Low">Low</option><option value="Medium">Medium</option><option value="High">High</option><option value="Urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Due Date</label>
              <input type="date" value={taskForm.due_date} onChange={(e) => setTaskForm((p) => ({ ...p, due_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <textarea rows={2} value={taskForm.description} onChange={(e) => setTaskForm((p) => ({ ...p, description: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTaskOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">Create Task</button>
          </div>
        </form>
      </Modal>

      <Modal open={commOpen} onClose={() => setCommOpen(false)} title="Log Customer / Lead Interaction" maxWidth="max-w-md">
        <form onSubmit={handleCreateComm} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Channel</label>
              <select value={commForm.channel} onChange={(e) => setCommForm((p) => ({ ...p, channel: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="Phone Call">Phone Call</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Email">Email</option>
                <option value="Meeting">Meeting</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Direction</label>
              <select value={commForm.direction} onChange={(e) => setCommForm((p) => ({ ...p, direction: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="Outbound">Outbound</option>
                <option value="Inbound">Inbound</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Customer</label>
              <select value={commForm.customer_id} onChange={(e) => setCommForm((p) => ({ ...p, customer_id: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="">None</option>
                {customers.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Lead</label>
              <select value={commForm.lead_id} onChange={(e) => setCommForm((p) => ({ ...p, lead_id: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="">None</option>
                {leads.map((l) => <option key={l.id} value={String(l.id)}>{l.customer_name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Summary *</label>
            <textarea rows={3} required value={commForm.summary} onChange={(e) => setCommForm((p) => ({ ...p, summary: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCommOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">Save Log</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
