import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, FileDown, MessageCircle, Plus, Receipt } from 'lucide-react';
import { adminFetch, formatDate, formatINR } from '../../lib/api.ts';
import { generateInvoicePdf, generatePaymentReceiptPdf, type PdfBusinessProfile } from '../../lib/pdf.ts';
import type { AdminProduct, Customer } from '../../types/index.ts';
import { EmptyState, LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

interface InvoicesPaymentsProps {
  initialTab?: 'invoices' | 'payments';
  businessProfile: PdfBusinessProfile;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const InvoicesPaymentsModule: React.FC<InvoicesPaymentsProps> = ({
  initialTab = 'invoices',
  businessProfile,
  onNotify,
}) => {
  const [tab, setTab] = useState<'invoices' | 'payments'>(initialTab);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invForm, setInvForm] = useState({
    customer_id: '',
    issue_date: new Date().toISOString().slice(0, 10),
    due_date: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
    discount_amount: 0,
    shipping_charges: 0,
    notes: '',
    items: [{ product_id: '', product_name: '', hsn_code: '', quantity: 1, unit_price: 0, gst_rate: 12 }],
  });

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    customer_id: '',
    invoice_id: '',
    amount: 0,
    is_refund: false,
    payment_method: 'UPI',
    transaction_ref: '',
    payment_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, payRes, custRes, prodRes] = await Promise.all([
        adminFetch<{ invoices: Array<Record<string, unknown>> }>('/api/admin/invoices'),
        adminFetch<{ payments: Array<Record<string, unknown>> }>('/api/admin/payments'),
        adminFetch<{ customers: Customer[] }>('/api/admin/customers'),
        adminFetch<{ products: AdminProduct[] }>('/api/admin/products'),
      ]);
      setInvoices(invRes.invoices);
      setPayments(payRes.payments);
      setCustomers(custRes.customers);
      setProducts(prodRes.products);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load billing records', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/invoices', {
        method: 'POST',
        body: JSON.stringify({
          ...invForm,
          customer_id: Number(invForm.customer_id),
          items: invForm.items.map((it) => ({
            ...it,
            product_id: it.product_id ? Number(it.product_id) : null,
          })),
        }),
      });
      onNotify('Tax Invoice created');
      setInvModalOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create invoice', true);
    }
  };

  const openRecordPaymentForInvoice = (inv?: Record<string, unknown>) => {
    setPayForm({
      customer_id: inv ? String(inv['customer_id']) : customers[0] ? String(customers[0].id) : '',
      invoice_id: inv ? String(inv['id']) : '',
      amount: inv ? Number(inv['outstanding_amount']) : 0,
      is_refund: false,
      payment_method: 'UPI',
      transaction_ref: '',
      payment_date: new Date().toISOString().slice(0, 10),
      notes: '',
    });
    setPayModalOpen(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/payments', {
        method: 'POST',
        body: JSON.stringify({
          ...payForm,
          customer_id: Number(payForm.customer_id),
          invoice_id: payForm.invoice_id ? Number(payForm.invoice_id) : null,
        }),
      });
      onNotify(payForm.is_refund ? 'Refund recorded' : 'Payment recorded and invoice ledger updated');
      setPayModalOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to record payment', true);
    }
  };

  if (loading) return <LoadingPanel label="Loading invoices and payment ledger..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Invoices & Payment Ledger</h1>
          <p className="text-xs text-[#64748B] sm:text-sm">
            Generate Indian GST tax invoices, export branded PDFs, and track partial/full customer payments.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="flex flex-1 rounded-lg border border-[#E2E8F0] bg-white p-1 sm:flex-none">
            <button
              type="button"
              onClick={() => setTab('invoices')}
              className={`min-h-[36px] flex-1 rounded-md px-3 py-1.5 text-xs font-semibold sm:flex-none ${
                tab === 'invoices' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Invoices ({invoices.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('payments')}
              className={`min-h-[36px] flex-1 rounded-md px-3 py-1.5 text-xs font-semibold sm:flex-none ${
                tab === 'payments' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Payments ({payments.length})
            </button>
          </div>
          {tab === 'invoices' ? (
            <button
              type="button"
              onClick={() => {
                const pr = products[0];
                setInvForm({
                  customer_id: customers[0] ? String(customers[0].id) : '',
                  issue_date: new Date().toISOString().slice(0, 10),
                  due_date: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
                  discount_amount: 0,
                  shipping_charges: 0,
                  notes: '',
                  items: [
                    {
                      product_id: pr ? String(pr.id) : '',
                      product_name: pr?.name ?? '',
                      hsn_code: pr?.hsn_code ?? '',
                      quantity: 1,
                      unit_price: pr ? pr.wholesale_price || pr.selling_price : 0,
                      gst_rate: pr?.gst_rate ?? 12,
                    },
                  ],
                });
                setInvModalOpen(true);
              }}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white sm:w-auto"
            >
              <Plus className="h-4 w-4" /> Manual Invoice
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openRecordPaymentForInvoice()}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-[#00C853] px-4 py-2 text-sm font-semibold text-white sm:w-auto"
            >
              <Plus className="h-4 w-4" /> Record Payment
            </button>
          )}
        </div>
      </div>

      {tab === 'invoices' ? (
        invoices.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-6 w-6" />}
            title="No invoices issued yet"
            description="Generate an invoice from a Sales Order or create a manual Tax Invoice."
          />
        ) : (
          <>
            {/* Mobile Invoice Cards */}
            <div className="space-y-3 md:hidden">
              {invoices.map((inv) => (
                <div key={String(inv['id'])} className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-semibold text-[#005EB8]">
                        {String(inv['invoice_number'])}
                      </span>
                      <p className="mt-0.5 truncate text-sm font-semibold text-[#102A43]">
                        {String(inv['customer_name'])}
                      </p>
                      <p className="truncate text-xs text-[#64748B]">
                        {String(inv['organization_name'] || inv['customer_phone'])}
                      </p>
                    </div>
                    <StatusLabel status={String(inv['status'])} />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-[#F8FBFD] p-2.5 text-center">
                    <div>
                      <p className="text-[10px] text-[#64748B]">Total</p>
                      <p className="font-mono text-xs font-semibold text-[#102A43] tabular-nums">
                        {formatINR(Number(inv['grand_total']))}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#64748B]">Paid</p>
                      <p className="font-mono text-xs font-semibold text-[#22C55E] tabular-nums">
                        {formatINR(Number(inv['amount_paid']))}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#64748B]">Outstanding</p>
                      <p className="font-mono text-xs font-bold text-[#EF4444] tabular-nums">
                        {formatINR(Number(inv['outstanding_amount']))}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#64748B]">
                    <span>Issued: {formatDate(String(inv['issue_date']))}</span>
                    <span className="font-mono">Due: {formatDate(String(inv['due_date']))}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        generateInvoicePdf(inv, (inv['items'] as Array<Record<string, unknown>>) ?? [], businessProfile)
                      }
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43] hover:bg-[#F8FBFD]"
                    >
                      <FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> PDF
                    </button>
                    <a
                      href={`https://wa.me/${String(inv['customer_phone'] ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(
                        `Hello ${String(inv['customer_name'])}, Invoice ${String(inv['invoice_number'])} for ${formatINR(Number(inv['grand_total']))} (Balance due: ${formatINR(Number(inv['outstanding_amount']))}) from DECCAN ENTERPRISES.`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                    {Number(inv['outstanding_amount']) > 0 && inv['status'] !== 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => openRecordPaymentForInvoice(inv)}
                        className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-lg bg-[#00C853] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Receive Payment
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Invoice Table */}
            <div className="hidden overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:block">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3">Invoice #</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Issued / Due</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3 text-right">Paid</th>
                      <th className="px-4 py-3 text-right">Outstanding</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {invoices.map((inv) => (
                      <tr key={String(inv['id'])} className="hover:bg-[#F8FBFD]">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#005EB8]">
                          {String(inv['invoice_number'])}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#102A43]">{String(inv['customer_name'])}</div>
                          <div className="text-xs text-[#64748B]">{String(inv['organization_name'] || inv['customer_phone'])}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#64748B]">
                          <div>{formatDate(String(inv['issue_date']))}</div>
                          <div className="font-mono">Due: {formatDate(String(inv['due_date']))}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatINR(Number(inv['grand_total']))}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#22C55E] tabular-nums">
                          {formatINR(Number(inv['amount_paid']))}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#EF4444] tabular-nums">
                          {formatINR(Number(inv['outstanding_amount']))}
                        </td>
                        <td className="px-4 py-3"><StatusLabel status={String(inv['status'])} /></td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                generateInvoicePdf(inv, (inv['items'] as Array<Record<string, unknown>>) ?? [], businessProfile)
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium hover:bg-white"
                            >
                              <FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> PDF
                            </button>
                            <a
                              href={`https://wa.me/${String(inv['customer_phone'] ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(
                                `Hello ${String(inv['customer_name'])}, Invoice ${String(inv['invoice_number'])} for ${formatINR(Number(inv['grand_total']))} (Balance due: ${formatINR(Number(inv['outstanding_amount']))}) from DECCAN ENTERPRISES.`,
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-800"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                            {Number(inv['outstanding_amount']) > 0 && inv['status'] !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => openRecordPaymentForInvoice(inv)}
                                className="rounded-md bg-[#00C853] px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                Receive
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
          </>
        )
      ) : payments.length === 0 ? (
        <EmptyState
          icon={<CreditCard className="h-6 w-6" />}
          title="No payments recorded yet"
          description="Record Cash, UPI, Bank Transfer, or Cheque payments against customer invoices."
        />
      ) : (
        <>
          {/* Mobile Payment Cards */}
          <div className="space-y-3 md:hidden">
            {payments.map((pay) => (
              <div key={String(pay['id'])} className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-[#005EB8]">
                      {String(pay['payment_number'])}
                    </span>
                    <p className="mt-0.5 truncate text-sm font-semibold text-[#102A43]">
                      {String(pay['customer_name'])}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-[#64748B]">
                      {String(pay['invoice_number'] || 'On Account')}
                    </p>
                  </div>
                  <p className={`shrink-0 font-mono text-sm font-bold tabular-nums ${pay['is_refund'] ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>
                    {pay['is_refund'] ? '-' : ''}
                    {formatINR(Number(pay['amount']))}
                  </p>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                  <span>
                    <strong className="text-[#102A43]">{String(pay['payment_method'])}</strong>
                    {pay['transaction_ref'] ? <span className="ml-1 font-mono">({String(pay['transaction_ref'])})</span> : null}
                  </span>
                  <span className="font-mono">{formatDate(String(pay['payment_date']))}</span>
                </div>
                <div className="mt-3 border-t border-[#E2E8F0] pt-3">
                  <button
                    type="button"
                    onClick={() => generatePaymentReceiptPdf(pay, businessProfile)}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43] hover:bg-[#F8FBFD]"
                  >
                    <FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> Download Receipt PDF
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Payment Table */}
          <div className="hidden overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3">Payment #</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Method / Ref</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {payments.map((pay) => (
                    <tr key={String(pay['id'])} className="hover:bg-[#F8FBFD]">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#005EB8]">{String(pay['payment_number'])}</td>
                      <td className="px-4 py-3 text-sm font-medium text-[#102A43]">{String(pay['customer_name'])}</td>
                      <td className="px-4 py-3 font-mono text-xs text-[#64748B]">{String(pay['invoice_number'] || 'On Account')}</td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-medium text-[#102A43]">{String(pay['payment_method'])}</span>
                        {pay['transaction_ref'] ? <span className="ml-1.5 font-mono text-[#64748B]">({String(pay['transaction_ref'])})</span> : null}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#64748B]">{formatDate(String(pay['payment_date']))}</td>
                      <td className={`px-4 py-3 text-right font-mono text-sm font-bold tabular-nums ${pay['is_refund'] ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>
                        {pay['is_refund'] ? '-' : ''}
                        {formatINR(Number(pay['amount']))}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => generatePaymentReceiptPdf(pay, businessProfile)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium hover:bg-white"
                        >
                          <FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> Receipt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Manual Invoice Modal */}
      <Modal open={invModalOpen} onClose={() => setInvModalOpen(false)} title="Create Tax Invoice" maxWidth="max-w-3xl">
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Customer *</label>
              <select required value={invForm.customer_id} onChange={(e) => setInvForm((p) => ({ ...p, customer_id: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="">Select Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Issue Date</label>
              <input type="date" value={invForm.issue_date} onChange={(e) => setInvForm((p) => ({ ...p, issue_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Due Date</label>
              <input type="date" value={invForm.due_date} onChange={(e) => setInvForm((p) => ({ ...p, due_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Invoice Line Items</span>
              <button
                type="button"
                onClick={() => {
                  const pr = products[0];
                  setInvForm((p) => ({
                    ...p,
                    items: [
                      ...p.items,
                      {
                        product_id: pr ? String(pr.id) : '',
                        product_name: pr?.name ?? '',
                        hsn_code: pr?.hsn_code ?? '',
                        quantity: 1,
                        unit_price: pr ? pr.wholesale_price || pr.selling_price : 0,
                        gst_rate: pr?.gst_rate ?? 12,
                      },
                    ],
                  }));
                }}
                className="text-xs font-semibold text-[#005EB8]"
              >
                + Add Item
              </button>
            </div>
            {invForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-2.5 sm:grid-cols-12 sm:border-0 sm:bg-transparent sm:p-0">
                <div className="col-span-3 sm:col-span-5">
                  <label className="mb-0.5 block text-[10px] font-medium text-[#64748B] sm:hidden">Product</label>
                  <select
                    value={it.product_id}
                    onChange={(e) => {
                      const pr = products.find((x) => String(x.id) === e.target.value);
                      setInvForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                product_id: e.target.value,
                                product_name: pr?.name ?? '',
                                hsn_code: pr?.hsn_code ?? '',
                                unit_price: pr ? pr.wholesale_price || pr.selling_price : 0,
                                gst_rate: pr?.gst_rate ?? 12,
                              }
                            : r,
                        ),
                      }));
                    }}
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs"
                  >
                    {products.map((pr) => (
                      <option key={pr.id} value={String(pr.id)}>{pr.name}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-medium text-[#64748B] sm:hidden">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={it.quantity}
                    onChange={(e) =>
                      setInvForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-0.5 block text-[10px] font-medium text-[#64748B] sm:hidden">Rate (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={it.unit_price}
                    onChange={(e) =>
                      setInvForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, unit_price: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-medium text-[#64748B] sm:hidden">GST %</label>
                  <input
                    type="number"
                    min={0}
                    max={28}
                    value={it.gst_rate}
                    onChange={(e) =>
                      setInvForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, gst_rate: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 font-mono text-xs"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setInvModalOpen(false)} className="min-h-[42px] rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm sm:min-h-0">Cancel</button>
            <button type="submit" className="min-h-[42px] rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white sm:min-h-0">Issue Invoice</button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal open={payModalOpen} onClose={() => setPayModalOpen(false)} title="Record Customer Payment" maxWidth="max-w-md">
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Customer *</label>
            <select required value={payForm.customer_id} onChange={(e) => setPayForm((p) => ({ ...p, customer_id: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
              <option value="">Select Customer</option>
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Linked Invoice (Optional)</label>
            <select
              value={payForm.invoice_id}
              onChange={(e) => {
                const inv = invoices.find((x) => String(x['id']) === e.target.value);
                setPayForm((p) => ({
                  ...p,
                  invoice_id: e.target.value,
                  customer_id: inv ? String(inv['customer_id']) : p.customer_id,
                  amount: inv ? Number(inv['outstanding_amount']) : p.amount,
                }));
              }}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            >
              <option value="">On Account / General Payment</option>
              {invoices
                .filter((i) => i['status'] !== 'Cancelled')
                .map((i) => (
                  <option key={String(i['id'])} value={String(i['id'])}>
                    {String(i['invoice_number'])} (Bal: {formatINR(Number(i['outstanding_amount']))})
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Amount (₹) *</label>
              <input type="number" step="0.01" min={0.01} required value={payForm.amount} onChange={(e) => setPayForm((p) => ({ ...p, amount: Number(e.target.value) }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Method</label>
              <select value={payForm.payment_method} onChange={(e) => setPayForm((p) => ({ ...p, payment_method: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Transaction Reference</label>
              <input type="text" value={payForm.transaction_ref} onChange={(e) => setPayForm((p) => ({ ...p, transaction_ref: e.target.value }))} placeholder="UTR / Cheque #" className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Payment Date</label>
              <input type="date" value={payForm.payment_date} onChange={(e) => setPayForm((p) => ({ ...p, payment_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
          </div>
          <label className="inline-flex min-h-[36px] items-center gap-2 text-xs text-[#64748B]">
            <input type="checkbox" checked={payForm.is_refund} onChange={(e) => setPayForm((p) => ({ ...p, is_refund: e.target.checked }))} />
            Mark as Refund Entry
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setPayModalOpen(false)} className="min-h-[42px] rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm sm:min-h-0">Cancel</button>
            <button type="submit" className="min-h-[42px] rounded-lg bg-[#00C853] px-5 py-2 text-sm font-semibold text-white sm:min-h-0">Save Payment</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
