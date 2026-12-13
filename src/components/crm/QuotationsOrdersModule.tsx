import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightCircle, FileDown, FileText, MessageCircle, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { adminFetch, formatDate, formatINR } from '../../lib/api.ts';
import { generateQuotationPdf, type PdfBusinessProfile } from '../../lib/pdf.ts';
import type { AdminProduct, Customer } from '../../types/index.ts';
import { EmptyState, LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

interface QuotationsOrdersProps {
  initialTab?: 'quotations' | 'orders';
  preselectedCustomerId?: number | null;
  onClearPreselectedCustomer?: () => void;
  businessProfile: PdfBusinessProfile;
  onNotify: (msg: string, isError?: boolean) => void;
  onOpenInvoices?: () => void;
}

const ORDER_STATUSES = [
  'Pending',
  'Confirmed',
  'Processing',
  'Ready for Dispatch',
  'Dispatched',
  'Delivered',
  'Cancelled',
];

export const QuotationsOrdersModule: React.FC<QuotationsOrdersProps> = ({
  initialTab = 'quotations',
  preselectedCustomerId,
  onClearPreselectedCustomer,
  businessProfile,
  onNotify,
  onOpenInvoices,
}) => {
  const [tab, setTab] = useState<'quotations' | 'orders'>(initialTab);
  const [quotations, setQuotations] = useState<Array<Record<string, unknown>>>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const [qtOpen, setQtOpen] = useState(false);
  const [qtForm, setQtForm] = useState({
    customer_id: '',
    valid_until: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
    payment_terms: 'Net 15 Days',
    discount_amount: 0,
    additional_charges: 0,
    notes: '',
    status: 'Draft' as 'Draft' | 'Sent',
    items: [{ product_id: '', product_name: '', sku: '', hsn_code: '', quantity: 1, unit_price: 0, discount_percent: 0, gst_rate: 12 }],
  });

  const [ordOpen, setOrdOpen] = useState(false);
  const [ordForm, setOrdForm] = useState({
    customer_id: '',
    delivery_address: '',
    order_date: new Date().toISOString().slice(0, 10),
    expected_delivery_date: '',
    discount_amount: 0,
    additional_charges: 0,
    internal_notes: '',
    items: [{ product_id: '', product_name: '', sku: '', hsn_code: '', quantity: 1, unit_price: 0, gst_rate: 12 }],
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [qtRes, ordRes, custRes, prodRes] = await Promise.all([
        adminFetch<{ quotations: Array<Record<string, unknown>> }>('/api/admin/quotations'),
        adminFetch<{ orders: Array<Record<string, unknown>> }>('/api/admin/orders'),
        adminFetch<{ customers: Customer[] }>('/api/admin/customers'),
        adminFetch<{ products: AdminProduct[] }>('/api/admin/products'),
      ]);
      setQuotations(qtRes.quotations);
      setOrders(ordRes.orders);
      setCustomers(custRes.customers);
      setProducts(prodRes.products);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load sales records', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (preselectedCustomerId && products.length) {
      setTab('quotations');
      setQtForm((prev) => ({
        ...prev,
        customer_id: String(preselectedCustomerId),
        items: [
          {
            product_id: String(products[0].id),
            product_name: products[0].name,
            sku: products[0].sku,
            hsn_code: products[0].hsn_code,
            quantity: 1,
            unit_price: products[0].wholesale_price || products[0].selling_price,
            discount_percent: 0,
            gst_rate: products[0].gst_rate,
          },
        ],
      }));
      setQtOpen(true);
      onClearPreselectedCustomer?.();
    }
  }, [preselectedCustomerId, products, onClearPreselectedCustomer]);

  const calcQtSummary = () => {
    let sub = 0;
    let itemDisc = 0;
    let gst = 0;
    for (const it of qtForm.items) {
      const g = it.quantity * it.unit_price;
      const d = (g * it.discount_percent) / 100;
      const taxBase = g - d;
      sub += g;
      itemDisc += d;
      gst += (taxBase * it.gst_rate) / 100;
    }
    const totalDisc = itemDisc + qtForm.discount_amount;
    const taxable = Math.max(0, sub - totalDisc);
    const ratio = sub - itemDisc > 0 ? taxable / (sub - itemDisc) : 1;
    const finalGst = gst * ratio;
    const grand = taxable + finalGst + qtForm.additional_charges;
    return { sub, totalDisc, taxable, finalGst, grand };
  };

  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/quotations', {
        method: 'POST',
        body: JSON.stringify({
          ...qtForm,
          customer_id: Number(qtForm.customer_id),
          items: qtForm.items.map((it) => ({
            ...it,
            product_id: it.product_id ? Number(it.product_id) : null,
          })),
        }),
      });
      onNotify('Quotation created');
      setQtOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create quotation', true);
    }
  };

  const handleQtStatus = async (id: number, status: string) => {
    try {
      await adminFetch(`/api/admin/quotations/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onNotify(`Quotation marked ${status}`);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status', true);
    }
  };

  const handleConvertToOrder = async (id: number) => {
    try {
      await adminFetch(`/api/admin/quotations/${id}/convert-order`, { method: 'POST' });
      onNotify('Quotation converted to Sales Order');
      loadAll();
      setTab('orders');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to convert to order', true);
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/orders', {
        method: 'POST',
        body: JSON.stringify({
          ...ordForm,
          customer_id: Number(ordForm.customer_id),
          items: ordForm.items.map((it) => ({
            ...it,
            product_id: it.product_id ? Number(it.product_id) : null,
          })),
        }),
      });
      onNotify('Sales order created');
      setOrdOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create order', true);
    }
  };

  const handleOrderStatus = async (orderId: number, status: string) => {
    try {
      await adminFetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onNotify(`Order status updated to ${status}`);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Order update failed', true);
    }
  };

  const handleGenerateInvoice = async (orderId: number) => {
    try {
      await adminFetch(`/api/admin/orders/${orderId}/invoice`, { method: 'POST' });
      onNotify('Tax Invoice generated');
      loadAll();
      onOpenInvoices?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invoice generation failed', true);
    }
  };

  if (loading) return <LoadingPanel label="Loading quotations and sales orders..." />;
  const qtSum = calcQtSummary();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Quotations & Sales Orders</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Prepare GST-calculated wholesale quotations, export branded PDFs, convert to orders, and manage dispatch stock.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="flex rounded-lg border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() => setTab('quotations')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'quotations' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Quotations ({quotations.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'orders' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Sales Orders ({orders.length})
            </button>
          </div>
          {tab === 'quotations' ? (
            <button
              type="button"
              onClick={() => {
                const p = products[0];
                setQtForm({
                  customer_id: customers[0] ? String(customers[0].id) : '',
                  valid_until: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
                  payment_terms: 'Net 15 Days',
                  discount_amount: 0,
                  additional_charges: 0,
                  notes: '',
                  status: 'Draft',
                  items: [
                    {
                      product_id: p ? String(p.id) : '',
                      product_name: p?.name ?? '',
                      sku: p?.sku ?? '',
                      hsn_code: p?.hsn_code ?? '',
                      quantity: 1,
                      unit_price: p ? p.wholesale_price || p.selling_price : 0,
                      discount_percent: 0,
                      gst_rate: p?.gst_rate ?? 12,
                    },
                  ],
                });
                setQtOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> New Quotation
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const p = products[0];
                setOrdForm({
                  customer_id: customers[0] ? String(customers[0].id) : '',
                  delivery_address: customers[0]?.shipping_address || customers[0]?.billing_address || '',
                  order_date: new Date().toISOString().slice(0, 10),
                  expected_delivery_date: '',
                  discount_amount: 0,
                  additional_charges: 0,
                  internal_notes: '',
                  items: [
                    {
                      product_id: p ? String(p.id) : '',
                      product_name: p?.name ?? '',
                      sku: p?.sku ?? '',
                      hsn_code: p?.hsn_code ?? '',
                      quantity: 1,
                      unit_price: p ? p.wholesale_price || p.selling_price : 0,
                      gst_rate: p?.gst_rate ?? 12,
                    },
                  ],
                });
                setOrdOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> New Order
            </button>
          )}
        </div>
      </div>

      {tab === 'quotations' ? (
        quotations.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title="No quotations created yet"
            description="Create a wholesale quotation for any customer, calculate GST, download PDF, and convert to a sales order."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            {/* Mobile Quotation Cards */}
            <div className="divide-y divide-[#E2E8F0] md:hidden">
              {quotations.map((q) => (
                <div key={String(q['id'])} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-semibold text-[#005EB8]">{String(q['quotation_number'])}</span>
                      <p className="font-heading text-base font-semibold text-[#102A43]">{String(q['customer_name'])}</p>
                      <p className="text-xs text-[#64748B]">{String(q['organization_name'] || q['customer_phone'])}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block text-[10px] text-[#64748B]">Grand Total</span>
                      <span className="font-mono text-sm font-bold text-[#102A43] tabular-nums">
                        {formatINR(Number(q['grand_total']))}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span>Valid Until: <span className="font-mono">{formatDate(String(q['valid_until']))}</span></span>
                    <StatusLabel status={String(q['status'])} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <select
                      value={String(q['status'])}
                      disabled={q['status'] === 'Converted to Order'}
                      onChange={(e) => handleQtStatus(Number(q['id']), e.target.value)}
                      className="min-h-[38px] flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] px-2.5 py-1.5 text-xs font-medium"
                    >
                      {['Draft', 'Sent', 'Viewed', 'Accepted', 'Rejected', 'Expired', 'Converted to Order'].map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        generateQuotationPdf(q, (q['items'] as Array<Record<string, unknown>>) ?? [], businessProfile)
                      }
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium"
                    >
                      <FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> PDF
                    </button>
                    <a
                      href={`https://wa.me/${String(q['customer_phone'] ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(
                        `Hello ${String(q['customer_name'])}, please find Quotation ${String(q['quotation_number'])} from DECCAN ENTERPRISES for Total ${formatINR(Number(q['grand_total']))}.`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800"
                    >
                      <MessageCircle className="h-4 w-4" />
                    </a>
                    {q['status'] !== 'Converted to Order' && (
                      <button
                        type="button"
                        onClick={() => handleConvertToOrder(Number(q['id']))}
                        className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <ArrowRightCircle className="h-3.5 w-3.5" /> Convert to Order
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
                    <th className="px-4 py-3">Quotation #</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Valid Until</th>
                    <th className="px-4 py-3 text-right">Grand Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {quotations.map((q) => (
                    <tr key={String(q['id'])} className="hover:bg-[#F8FBFD]">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#005EB8]">{String(q['quotation_number'])}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#102A43]">{String(q['customer_name'])}</div>
                        <div className="text-xs text-[#64748B]">{String(q['organization_name'] || q['customer_phone'])}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-[#64748B]">{formatDate(String(q['valid_until']))}</td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-bold tabular-nums">
                        {formatINR(Number(q['grand_total']))}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={String(q['status'])}
                          disabled={q['status'] === 'Converted to Order'}
                          onChange={(e) => handleQtStatus(Number(q['id']), e.target.value)}
                          className="rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-xs font-medium"
                        >
                          {['Draft', 'Sent', 'Viewed', 'Accepted', 'Rejected', 'Expired', 'Converted to Order'].map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              generateQuotationPdf(q, (q['items'] as Array<Record<string, unknown>>) ?? [], businessProfile)
                            }
                            title="Download Quotation PDF"
                            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium hover:bg-white"
                          >
                            <FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> PDF
                          </button>
                          <a
                            href={`https://wa.me/${String(q['customer_phone'] ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(
                              `Hello ${String(q['customer_name'])}, please find Quotation ${String(q['quotation_number'])} from DECCAN ENTERPRISES for Total ${formatINR(Number(q['grand_total']))}.`,
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                          {q['status'] !== 'Converted to Order' && (
                            <button
                              type="button"
                              onClick={() => handleConvertToOrder(Number(q['id']))}
                              className="inline-flex items-center gap-1 rounded-md bg-[#005EB8] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              <ArrowRightCircle className="h-3.5 w-3.5" /> To Order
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
        )
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="h-6 w-6" />}
          title="No sales orders yet"
          description="Convert an accepted quotation or create a manual sales order to track fulfillment and inventory deduction."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {/* Mobile Sales Order Cards */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {orders.map((o) => {
              const inv = o['invoice'] as Record<string, unknown> | null;
              return (
                <div key={String(o['id'])} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-semibold text-[#005EB8]">{String(o['order_number'])}</span>
                      <p className="font-heading text-base font-semibold text-[#102A43]">{String(o['customer_name'])}</p>
                      <p className="text-xs text-[#64748B]">{String(o['organization_name'] || o['customer_phone'])}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono text-sm font-bold text-[#102A43] tabular-nums">
                        {formatINR(Number(o['total_amount']))}
                      </span>
                      <p className="mt-0.5 text-[11px] font-mono text-[#64748B]">{formatDate(String(o['order_date']))}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <StatusLabel status={String(o['payment_status'])} />
                    {inv && <span className="font-mono text-xs font-semibold text-[#00C853]">{String(inv['invoice_number'])}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <select
                      value={String(o['status'])}
                      onChange={(e) => handleOrderStatus(Number(o['id']), e.target.value)}
                      className="min-h-[38px] flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] px-2.5 py-1.5 text-xs font-medium"
                    >
                      {ORDER_STATUSES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                    {!inv && o['status'] !== 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => handleGenerateInvoice(Number(o['id']))}
                        className="min-h-[38px] rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Generate Invoice
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tablet & Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Order Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Order Status</th>
                  <th className="px-4 py-3 text-right">Billing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {orders.map((o) => {
                  const inv = o['invoice'] as Record<string, unknown> | null;
                  return (
                    <tr key={String(o['id'])} className="hover:bg-[#F8FBFD]">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#005EB8]">{String(o['order_number'])}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#102A43]">{String(o['customer_name'])}</div>
                        <div className="text-xs text-[#64748B]">{String(o['organization_name'] || o['customer_phone'])}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-[#64748B]">{formatDate(String(o['order_date']))}</td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-bold tabular-nums">
                        {formatINR(Number(o['total_amount']))}
                      </td>
                      <td className="px-4 py-3"><StatusLabel status={String(o['payment_status'])} /></td>
                      <td className="px-4 py-3">
                        <select
                          value={String(o['status'])}
                          onChange={(e) => handleOrderStatus(Number(o['id']), e.target.value)}
                          className="rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-xs font-medium"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {inv ? (
                          <span className="font-mono text-xs font-semibold text-[#00C853]">
                            {String(inv['invoice_number'])}
                          </span>
                        ) : (
                          o['status'] !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => handleGenerateInvoice(Number(o['id']))}
                              className="rounded-md bg-[#005EB8] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Generate Invoice
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Quotation Modal */}
      <Modal open={qtOpen} onClose={() => setQtOpen(false)} title="Create Wholesale Quotation" maxWidth="max-w-4xl">
        <form onSubmit={handleCreateQuotation} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Customer *</label>
              <select
                required
                value={qtForm.customer_id}
                onChange={(e) => setQtForm((p) => ({ ...p, customer_id: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                <option value="">Select Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} {c.organization_name ? `(${c.organization_name})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Valid Until</label>
              <input type="date" value={qtForm.valid_until} onChange={(e) => setQtForm((p) => ({ ...p, valid_until: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Payment Terms</label>
              <input type="text" value={qtForm.payment_terms} onChange={(e) => setQtForm((p) => ({ ...p, payment_terms: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#102A43]">Line Items</span>
              <button
                type="button"
                onClick={() => {
                  const pr = products[0];
                  setQtForm((p) => ({
                    ...p,
                    items: [
                      ...p.items,
                      {
                        product_id: pr ? String(pr.id) : '',
                        product_name: pr?.name ?? '',
                        sku: pr?.sku ?? '',
                        hsn_code: pr?.hsn_code ?? '',
                        quantity: 1,
                        unit_price: pr ? pr.wholesale_price || pr.selling_price : 0,
                        discount_percent: 0,
                        gst_rate: pr?.gst_rate ?? 12,
                      },
                    ],
                  }));
                }}
                className="text-xs font-semibold text-[#005EB8]"
              >
                + Add Product Line
              </button>
            </div>
            {qtForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-2 items-end gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-2.5 sm:grid-cols-12 sm:items-center sm:p-2">
                <div className="col-span-2 sm:col-span-4">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Product</label>
                  <select
                    value={it.product_id}
                    onChange={(e) => {
                      const pr = products.find((x) => String(x.id) === e.target.value);
                      setQtForm((p) => ({
                        ...p,
                        items: p.items.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                product_id: e.target.value,
                                product_name: pr?.name ?? row.product_name,
                                sku: pr?.sku ?? '',
                                hsn_code: pr?.hsn_code ?? '',
                                unit_price: pr ? pr.wholesale_price || pr.selling_price : row.unit_price,
                                gst_rate: pr?.gst_rate ?? row.gst_rate,
                              }
                            : row,
                        ),
                      }));
                    }}
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="">Custom Item</option>
                    {products.map((pr) => (
                      <option key={pr.id} value={String(pr.id)}>{pr.name}</option>
                    ))}
                  </select>
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Qty</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="Qty"
                    value={it.quantity}
                    onChange={(e) =>
                      setQtForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Rate ₹</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    placeholder="Rate ₹"
                    value={it.unit_price}
                    onChange={(e) =>
                      setQtForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, unit_price: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="col-span-1 sm:col-span-1">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Disc%</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Disc%"
                    value={it.discount_percent}
                    onChange={(e) =>
                      setQtForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, discount_percent: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-1.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">GST%</label>
                  <input
                    type="number"
                    min={0}
                    max={28}
                    placeholder="GST%"
                    value={it.gst_rate}
                    onChange={(e) =>
                      setQtForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, gst_rate: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <button
                  type="button"
                  disabled={qtForm.items.length === 1}
                  onClick={() => setQtForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}
                  className="col-span-2 flex min-h-[34px] items-center justify-center gap-1 rounded border border-[#E2E8F0] bg-white text-xs text-[#94A3B8] hover:text-[#EF4444] disabled:opacity-30 sm:col-span-1 sm:min-h-0 sm:border-none sm:bg-transparent"
                >
                  <Trash2 className="h-4 w-4" />
                  <span className="sm:hidden">Remove line</span>
                </button>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Extra Discount (₹)</label>
              <input type="number" min={0} value={qtForm.discount_amount} onChange={(e) => setQtForm((p) => ({ ...p, discount_amount: Number(e.target.value) }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Shipping / Additional Charges (₹)</label>
              <input type="number" min={0} value={qtForm.additional_charges} onChange={(e) => setQtForm((p) => ({ ...p, additional_charges: Number(e.target.value) }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FBFD] p-3 text-xs space-y-1">
              <div className="flex justify-between"><span>Subtotal:</span><span className="font-mono">{formatINR(qtSum.sub)}</span></div>
              <div className="flex justify-between"><span>Taxable:</span><span className="font-mono">{formatINR(qtSum.taxable)}</span></div>
              <div className="flex justify-between"><span>GST:</span><span className="font-mono">{formatINR(qtSum.finalGst)}</span></div>
              <div className="flex justify-between border-t border-[#E2E8F0] pt-1 font-bold text-[#005EB8]"><span>Grand Total:</span><span className="font-mono">{formatINR(qtSum.grand)}</span></div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setQtOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white">Save Quotation</button>
          </div>
        </form>
      </Modal>

      {/* Manual Sales Order Modal */}
      <Modal open={ordOpen} onClose={() => setOrdOpen(false)} title="Create Sales Order" maxWidth="max-w-3xl">
        <form onSubmit={handleCreateOrder} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Customer *</label>
              <select
                required
                value={ordForm.customer_id}
                onChange={(e) => {
                  const cust = customers.find((c) => String(c.id) === e.target.value);
                  setOrdForm((p) => ({
                    ...p,
                    customer_id: e.target.value,
                    delivery_address: cust?.shipping_address || cust?.billing_address || p.delivery_address,
                  }));
                }}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                <option value="">Select Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Order Date</label>
              <input type="date" value={ordForm.order_date} onChange={(e) => setOrdForm((p) => ({ ...p, order_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Expected Delivery</label>
              <input type="date" value={ordForm.expected_delivery_date} onChange={(e) => setOrdForm((p) => ({ ...p, expected_delivery_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Delivery Address</label>
            <input type="text" value={ordForm.delivery_address} onChange={(e) => setOrdForm((p) => ({ ...p, delivery_address: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Order Items</span>
              <button
                type="button"
                onClick={() => {
                  const pr = products[0];
                  setOrdForm((p) => ({
                    ...p,
                    items: [
                      ...p.items,
                      {
                        product_id: pr ? String(pr.id) : '',
                        product_name: pr?.name ?? '',
                        sku: pr?.sku ?? '',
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
                + Add Line
              </button>
            </div>
            {ordForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-2.5 sm:grid-cols-12 sm:items-center sm:p-2">
                <div className="col-span-3 sm:col-span-5">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Product</label>
                  <select
                    value={it.product_id}
                    onChange={(e) => {
                      const pr = products.find((x) => String(x.id) === e.target.value);
                      setOrdForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                product_id: e.target.value,
                                product_name: pr?.name ?? '',
                                sku: pr?.sku ?? '',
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
                      <option key={pr.id} value={String(pr.id)}>{pr.name} (Stock: {pr.current_stock})</option>
                    ))}
                  </select>
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={it.quantity}
                    onChange={(e) =>
                      setOrdForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Rate ₹</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={it.unit_price}
                    onChange={(e) =>
                      setOrdForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, unit_price: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">GST%</label>
                  <input
                    type="number"
                    min={0}
                    max={28}
                    value={it.gst_rate}
                    onChange={(e) =>
                      setOrdForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, gst_rate: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOrdOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white">Create Order</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
