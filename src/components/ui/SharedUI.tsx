import React from 'react';
import { AlertCircle, CheckCircle2, Clock, Loader2, X, XCircle } from 'lucide-react';

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-2xl', children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#102A43]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-[#E2E8F0] bg-white shadow-xl`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h3 className="font-heading text-base font-semibold text-[#102A43] sm:text-lg break-words">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-[#64748B] break-words">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-[#F8FBFD] hover:text-[#102A43]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-5">
          {children}
        </div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
}> = ({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', danger = false, loading = false }) => {
  if (!open) return null;
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <p className="text-sm leading-relaxed text-[#64748B]">{message}</p>
      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] w-full rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#102A43] hover:bg-[#F8FBFD] sm:min-h-0 sm:w-auto"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={onConfirm}
          className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 sm:min-h-0 sm:w-auto ${
            danger ? 'bg-[#EF4444] hover:bg-red-600' : 'bg-[#005EB8] hover:bg-[#004c96]'
          }`}
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
};

export const StatusLabel: React.FC<{ status: string }> = ({ status }) => {
  const s = status.toLowerCase();
  let tone = 'text-[#64748B] bg-slate-100 border-slate-200';
  let Icon = Clock;

  if (
    ['published', 'in stock', 'paid', 'delivered', 'converted', 'accepted', 'completed', 'received', 'active'].includes(s)
  ) {
    tone = 'text-emerald-800 bg-emerald-50 border-emerald-200';
    Icon = CheckCircle2;
  } else if (
    ['pending', 'draft', 'partially paid', 'partially received', 'limited stock', 'low stock', 'negotiation', 'in progress', 'processing'].includes(s)
  ) {
    tone = 'text-amber-800 bg-amber-50 border-amber-200';
    Icon = AlertCircle;
  } else if (
    ['out of stock', 'overdue', 'cancelled', 'rejected', 'lost', 'expired', 'archived', 'unpaid'].includes(s)
  ) {
    tone = 'text-red-800 bg-red-50 border-red-200';
    Icon = XCircle;
  } else if (['new lead', 'sent', 'confirmed', 'ordered', 'issued', 'dispatched', 'ready for dispatch'].includes(s)) {
    tone = 'text-[#005EB8] bg-sky-50 border-sky-200';
    Icon = CheckCircle2;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{status}</span>
    </span>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-white px-6 py-12 text-center">
    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#F8FBFD] text-[#005EB8] border border-[#E2E8F0]">
      {icon}
    </div>
    <h4 className="font-heading text-base font-semibold text-[#102A43]">{title}</h4>
    <p className="mt-1 max-w-md text-sm text-[#64748B]">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const LoadingPanel: React.FC<{ label?: string }> = ({ label = 'Loading records...' }) => (
  <div className="flex items-center justify-center gap-3 rounded-xl border border-[#E2E8F0] bg-white py-14 text-sm text-[#64748B]">
    <Loader2 className="h-5 w-5 animate-spin text-[#005EB8]" />
    <span>{label}</span>
  </div>
);
