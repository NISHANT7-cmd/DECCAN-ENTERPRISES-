import React, { useCallback, useEffect, useState } from 'react';
import { Building2, PackageCheck, Plus, ShoppingCart } from 'lucide-react';
import { adminFetch, formatDate, formatINR } from '../../lib/api.ts';
import type { AdminProduct, Supplier } from '../../types/index.ts';
import { EmptyState, LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

interface SuppliersPurchasesProps {
  initialTab?: 'suppliers' | 'purchases';
  onNotify: (msg: string, isError?: boolean) => void;
}

export const SuppliersPurchasesModule: React.FC<SuppliersPurchasesProps> = ({
  initialTab = 'suppliers',
  onNotify,
}) => {
  const [tab, setTab] = useState<'suppliers' | 'purchases'>(initialTab);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Array<Record<string, unknown>>>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);

  const [supModalOpen, setSupModalOpen] = useState(false);
  const [supForm, setSupForm] = useState({
    name: '',
    company_name: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
    contact_person: '',
    notes: '',
  });

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poForm, setPoForm] = useState({
    supplier_id: '',
    supplier_invoice_no: '',
    order_date: new Date().toISOString().slice(0, 10),
    expected_date: '',
    notes: '',
    items: [{ product_id: '', quantity_ordered: 10, unit_cost: 0, gst_rate: 12 }],
  });

  const [receivePo, setReceivePo] = useState<Record<string, unknown> | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<number, number>>({});

  const [payPo, setPayPo] = useState<Record<string, unknown> | null>(null);
  const [payForm, setPayForm] = useState({ amount: 0, payment_method: 'Bank Transfer', reference_no: '' });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [supRes, poRes, prodRes] = await Promise.all([
        adminFetch<{ suppliers: Supplier[] }>('/api/admin/suppliers'),
        adminFetch<{ purchases: Array<Record<string, unknown>> }>('/api/admin/purchases'),
        adminFetch<{ products: AdminProduct[] }>('/api/admin/products'),
      ]);
      setSuppliers(supRes.suppliers);
      setPurchases(poRes.purchases);
      setProducts(prodRes.products);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load suppliers & purchases', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/suppliers', { method: 'POST', body: JSON.stringify(supForm) });
      onNotify('Supplier added');
      setSupModalOpen(false);
      setSupForm({ name: '', company_name: '', phone: '', email: '', gstin: '', address: '', contact_person: '', notes: '' });
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create supplier', true);
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/purchases', {
        method: 'POST',
        body: JSON.stringify({
          ...poForm,
          supplier_id: Number(poForm.supplier_id),
          items: poForm.items.map((it) => ({
            ...it,
            product_id: Number(it.product_id),
          })),
        }),
      });
      onNotify('Purchase Order created');
      setPoModalOpen(false);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create Purchase Order', true);
    }
  };

  const openReceiveModal = (po: Record<string, unknown>) => {
    const items = (po['items'] as Array<Record<string, unknown>>) ?? [];
    const map: Record<number, number> = {};
    for (const it of items) {
      const rem = Math.max(0, Number(it['quantity_ordered']) - Number(it['quantity_received']));
      map[Number(it['id'])] = rem;
    }
    setReceiveQtys(map);
    setReceivePo(po);
  };

  const handleReceiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivePo) return;
    try {
      const payload = Object.entries(receiveQtys).map(([itemId, qty]) => ({
        item_id: Number(itemId),
        receive_qty: Number(qty),
      }));
      await adminFetch(`/api/admin/purchases/${String(receivePo['id'])}/receive`, {
        method: 'POST',
        body: JSON.stringify({ items: payload }),
      });
      onNotify('Stock received into inventory');
      setReceivePo(null);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to receive items', true);
    }
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPo) return;
    try {
      await adminFetch(`/api/admin/purchases/${String(payPo['id'])}/pay`, {
        method: 'POST',
        body: JSON.stringify(payForm),
      });
      onNotify('Supplier payment recorded');
      setPayPo(null);
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Payment failed', true);
    }
  };

  if (loading) return <LoadingPanel label="Loading suppliers & purchase orders..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Suppliers & Purchase Orders</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Manage surgical manufacturers/distributors, procure stock, and receive verified quantities into inventory.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="flex rounded-lg border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() => setTab('suppliers')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'suppliers' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Suppliers ({suppliers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('purchases')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                tab === 'purchases' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Purchase Orders ({purchases.length})
            </button>
          </div>
          {tab === 'suppliers' ? (
            <button
              type="button"
              onClick={() => setSupModalOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> Add Supplier
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPoForm({
                  supplier_id: suppliers[0] ? String(suppliers[0].id) : '',
                  supplier_invoice_no: '',
                  order_date: new Date().toISOString().slice(0, 10),
                  expected_date: '',
                  notes: '',
                  items: [
                    {
                      product_id: products[0] ? String(products[0].id) : '',
                      quantity_ordered: 10,
                      unit_cost: products[0]?.purchase_price || 0,
                      gst_rate: products[0]?.gst_rate || 12,
                    },
                  ],
                });
                setPoModalOpen(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> Create PO
            </button>
          )}
        </div>
      </div>

      {tab === 'suppliers' ? (
        suppliers.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title="No suppliers registered"
            description="Add surgical equipment manufacturers and wholesale vendors to track purchases and payables."
            action={
              <button type="button" onClick={() => setSupModalOpen(true)} className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">
                Add First Supplier
              </button>
            }
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            {/* Mobile Supplier Cards */}
            <div className="divide-y divide-[#E2E8F0] md:hidden">
              {suppliers.map((s) => (
                <div key={s.id} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-[#005EB8]">{s.supplier_code}</span>
                      <p className="font-heading text-base font-semibold text-[#102A43]">{s.company_name}</p>
                      <p className="text-xs text-[#64748B]">{s.contact_person || s.name}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block text-[10px] text-[#64748B]">Payable</span>
                      <span className="font-mono text-sm font-bold text-[#102A43] tabular-nums">
                        {formatINR(s.payable_balance ?? 0)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span>{s.phone}{s.email ? ` · ${s.email}` : ''}</span>
                    <span className="font-mono">{s.po_count ?? 0} POs{s.gstin ? ` · ${s.gstin}` : ''}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Tablet & Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Company / Contact</th>
                    <th className="px-4 py-3">Phone / Email</th>
                    <th className="px-4 py-3">GSTIN</th>
                    <th className="px-4 py-3 text-right">POs</th>
                    <th className="px-4 py-3 text-right">Payable Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {suppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F8FBFD]">
                      <td className="px-4 py-3 font-mono text-xs text-[#005EB8]">{s.supplier_code}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#102A43]">{s.company_name}</div>
                        <div className="text-xs text-[#64748B]">{s.contact_person || s.name}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div>{s.phone}</div>
                        {s.email && <div className="text-[#64748B]">{s.email}</div>}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#64748B]">{s.gstin || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs">{s.po_count ?? 0}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                        {formatINR(s.payable_balance ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : purchases.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart className="h-6 w-6" />}
          title="No purchase orders yet"
          description="Create a purchase order to replenish surgical inventory from your suppliers."
          action={
            suppliers.length > 0 && (
              <button type="button" onClick={() => setPoModalOpen(true)} className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">
                Create Purchase Order
              </button>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {/* Mobile Purchase Cards */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {purchases.map((po) => (
              <div key={String(po['id'])} className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-[#005EB8]">{String(po['po_number'])}</span>
                    <p className="font-heading text-base font-semibold text-[#102A43]">{String(po['supplier_name'])}</p>
                    <p className="text-xs text-[#64748B]">{formatDate(String(po['order_date']))}</p>
                  </div>
                  <StatusLabel status={String(po['status'])} />
                </div>
                <div className="flex items-center justify-between rounded-lg bg-[#F8FBFD] p-2.5 text-xs">
                  <span>Total: <strong className="font-mono tabular-nums">{formatINR(Number(po['total_amount']))}</strong></span>
                  <span>Paid: <strong className="font-mono text-[#22C55E] tabular-nums">{formatINR(Number(po['paid_amount']))}</strong></span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {po['status'] !== 'Received' && po['status'] !== 'Closed' && (
                    <button
                      type="button"
                      onClick={() => openReceiveModal(po)}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#00C853] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <PackageCheck className="h-3.5 w-3.5" /> Receive Goods
                    </button>
                  )}
                  {Number(po['paid_amount']) < Number(po['total_amount']) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayForm({
                          amount: Math.max(0, Number(po['total_amount']) - Number(po['paid_amount'])),
                          payment_method: 'Bank Transfer',
                          reference_no: '',
                        });
                        setPayPo(po);
                      }}
                      className="min-h-[38px] flex-1 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#102A43]"
                    >
                      Pay Supplier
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
                  <th className="px-4 py-3">PO Number</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Order Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {purchases.map((po) => (
                  <tr key={String(po['id'])} className="hover:bg-[#F8FBFD]">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#005EB8]">{String(po['po_number'])}</td>
                    <td className="px-4 py-3 text-sm font-medium text-[#102A43]">{String(po['supplier_name'])}</td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">{formatDate(String(po['order_date']))}</td>
                    <td className="px-4 py-3"><StatusLabel status={String(po['status'])} /></td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                      {formatINR(Number(po['total_amount']))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {formatINR(Number(po['paid_amount']))}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-2">
                        {po['status'] !== 'Received' && po['status'] !== 'Closed' && (
                          <button
                            type="button"
                            onClick={() => openReceiveModal(po)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#00C853] px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            <PackageCheck className="h-3.5 w-3.5" /> Receive
                          </button>
                        )}
                        {Number(po['paid_amount']) < Number(po['total_amount']) && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayForm({
                                amount: Math.max(0, Number(po['total_amount']) - Number(po['paid_amount'])),
                                payment_method: 'Bank Transfer',
                                reference_no: '',
                              });
                              setPayPo(po);
                            }}
                            className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium"
                          >
                            Pay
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
      )}

      {/* Add Supplier Modal */}
      <Modal open={supModalOpen} onClose={() => setSupModalOpen(false)} title="Add Supplier" maxWidth="max-w-xl">
        <form onSubmit={handleSaveSupplier} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Company Name *</label>
              <input type="text" required value={supForm.company_name} onChange={(e) => setSupForm((p) => ({ ...p, company_name: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Supplier / Contact Name *</label>
              <input type="text" required value={supForm.name} onChange={(e) => setSupForm((p) => ({ ...p, name: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Phone *</label>
              <input type="tel" required value={supForm.phone} onChange={(e) => setSupForm((p) => ({ ...p, phone: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Email</label>
              <input type="email" value={supForm.email} onChange={(e) => setSupForm((p) => ({ ...p, email: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">GSTIN</label>
              <input type="text" value={supForm.gstin} onChange={(e) => setSupForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Contact Person</label>
              <input type="text" value={supForm.contact_person} onChange={(e) => setSupForm((p) => ({ ...p, contact_person: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Address</label>
            <textarea rows={2} value={supForm.address} onChange={(e) => setSupForm((p) => ({ ...p, address: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSupModalOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white">Save Supplier</button>
          </div>
        </form>
      </Modal>

      {/* Create PO Modal */}
      <Modal open={poModalOpen} onClose={() => setPoModalOpen(false)} title="Create Purchase Order" maxWidth="max-w-2xl">
        <form onSubmit={handleCreatePo} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Supplier *</label>
              <select required value={poForm.supplier_id} onChange={(e) => setPoForm((p) => ({ ...p, supplier_id: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="">Select Supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.company_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Order Date</label>
              <input type="date" value={poForm.order_date} onChange={(e) => setPoForm((p) => ({ ...p, order_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Supplier Invoice No.</label>
              <input type="text" value={poForm.supplier_invoice_no} onChange={(e) => setPoForm((p) => ({ ...p, supplier_invoice_no: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#102A43]">Purchase Items</span>
              <button
                type="button"
                onClick={() =>
                  setPoForm((p) => ({
                    ...p,
                    items: [...p.items, { product_id: products[0] ? String(products[0].id) : '', quantity_ordered: 10, unit_cost: 0, gst_rate: 12 }],
                  }))
                }
                className="text-xs font-semibold text-[#005EB8]"
              >
                + Add Line
              </button>
            </div>
            {poForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-2.5 sm:grid-cols-12 sm:items-center sm:p-2">
                <div className="col-span-3 sm:col-span-5">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Product</label>
                  <select
                    value={it.product_id}
                    onChange={(e) => {
                      const pid = e.target.value;
                      const prod = products.find((pr) => String(pr.id) === pid);
                      setPoForm((p) => ({
                        ...p,
                        items: p.items.map((row, i) =>
                          i === idx
                            ? { ...row, product_id: pid, unit_cost: prod?.purchase_price ?? row.unit_cost, gst_rate: prod?.gst_rate ?? row.gst_rate }
                            : row,
                        ),
                      }));
                    }}
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs"
                  >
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
                    value={it.quantity_ordered}
                    onChange={(e) =>
                      setPoForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, quantity_ordered: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <label className="mb-1 block text-[10px] font-medium text-[#64748B] sm:hidden">Cost ₹</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    placeholder="Cost ₹"
                    value={it.unit_cost}
                    onChange={(e) =>
                      setPoForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, unit_cost: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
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
                      setPoForm((p) => ({
                        ...p,
                        items: p.items.map((r, i) => (i === idx ? { ...r, gst_rate: Number(e.target.value) } : r)),
                      }))
                    }
                    className="w-full rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPoModalOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white">Create PO</button>
          </div>
        </form>
      </Modal>

      {/* Receive Purchase Modal */}
      <Modal open={Boolean(receivePo)} onClose={() => setReceivePo(null)} title={`Receive Goods · ${String(receivePo?.['po_number'] ?? '')}`} maxWidth="max-w-lg">
        {receivePo && (
          <form onSubmit={handleReceiveSubmit} className="space-y-4">
            <p className="text-xs text-[#64748B]">Inventory increases strictly by the quantities actually received now.</p>
            <div className="space-y-2">
              {((receivePo['items'] as Array<Record<string, unknown>>) ?? []).map((it) => {
                const remaining = Math.max(0, Number(it['quantity_ordered']) - Number(it['quantity_received']));
                return (
                  <div key={String(it['id'])} className="flex flex-col gap-2 rounded-lg border border-[#E2E8F0] p-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <div>
                      <p className="font-semibold text-[#102A43]">{String(it['product_name'])}</p>
                      <p className="text-[#64748B]">Ordered: {String(it['quantity_ordered'])} · Already Received: {String(it['quantity_received'])}</p>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={remaining}
                      value={receiveQtys[Number(it['id'])] ?? 0}
                      onChange={(e) => setReceiveQtys((p) => ({ ...p, [Number(it['id'])]: Number(e.target.value) }))}
                      className="w-full rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 font-mono text-sm sm:w-24"
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReceivePo(null)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
              <button type="submit" className="rounded-lg bg-[#00C853] px-5 py-2 text-sm font-semibold text-white">Confirm Stock Receipt</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Supplier Payment Modal */}
      <Modal open={Boolean(payPo)} onClose={() => setPayPo(null)} title={`Record Supplier Payment · ${String(payPo?.['po_number'] ?? '')}`} maxWidth="max-w-md">
        <form onSubmit={handlePaySubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Amount (₹)</label>
            <input type="number" step="0.01" min={1} required value={payForm.amount} onChange={(e) => setPayForm((p) => ({ ...p, amount: Number(e.target.value) }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Payment Method</label>
            <select value={payForm.payment_method} onChange={(e) => setPayForm((p) => ({ ...p, payment_method: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="Cheque">Cheque</option>
              <option value="Cash">Cash</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Reference No.</label>
            <input type="text" value={payForm.reference_no} onChange={(e) => setPayForm((p) => ({ ...p, reference_no: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayPo(null)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">Record Payment</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
