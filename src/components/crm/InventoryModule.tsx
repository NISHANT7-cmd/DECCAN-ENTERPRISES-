import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownUp, Boxes, PlusCircle } from 'lucide-react';
import { adminFetch, formatINR } from '../../lib/api.ts';
import { LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

interface InventoryModuleProps {
  initialTab?: 'stock' | 'movements';
  onNotify: (msg: string, isError?: boolean) => void;
}

export const InventoryModule: React.FC<InventoryModuleProps> = ({ initialTab = 'stock', onNotify }) => {
  const [tab, setTab] = useState<'stock' | 'movements'>(initialTab);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [movements, setMovements] = useState<Array<Record<string, unknown>>>([]);
  const [valuation, setValuation] = useState({ totalUnits: 0, costValue: 0, wholesaleValue: 0 });
  const [filterMode, setFilterMode] = useState<'all' | 'low' | 'out'>('all');
  const [loading, setLoading] = useState(true);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustForm, setAdjustForm] = useState({
    product_id: '',
    transaction_type: 'Stock In',
    quantity: 1,
    reason: '',
    reference_number: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<{
        products: Array<Record<string, unknown>>;
        movements: Array<Record<string, unknown>>;
        valuation: { totalUnits: number; costValue: number; wholesaleValue: number };
      }>('/api/admin/inventory');
      setProducts(res.products);
      setMovements(res.movements);
      setValuation(res.valuation);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load inventory', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  const openAdjustFor = (productId?: number) => {
    setAdjustForm({
      product_id: productId ? String(productId) : products[0] ? String(products[0]['id']) : '',
      transaction_type: 'Stock In',
      quantity: 1,
      reason: '',
      reference_number: '',
    });
    setAdjustOpen(true);
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await adminFetch('/api/admin/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          ...adjustForm,
          product_id: Number(adjustForm.product_id),
          quantity: Number(adjustForm.quantity),
        }),
      });
      onNotify('Stock movement recorded');
      setAdjustOpen(false);
      loadInventory();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Stock adjustment failed', true);
    } finally {
      setSaving(false);
    }
  };

  const visibleProducts = products.filter((p) => {
    const qty = Number(p['current_stock']);
    const min = Number(p['min_stock_level']);
    if (filterMode === 'out') return qty <= 0;
    if (filterMode === 'low') return qty > 0 && qty <= min;
    return true;
  });

  if (loading) return <LoadingPanel label="Loading inventory ledger..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Inventory & Stock Control</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Real-time stock valuation, low-stock alerts, and immutable stock movement audit trail.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="flex rounded-lg border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() => setTab('stock')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'stock' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              <Boxes className="h-3.5 w-3.5" /> Stock Overview
            </button>
            <button
              type="button"
              onClick={() => setTab('movements')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'movements' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              <ArrowDownUp className="h-3.5 w-3.5" /> Movements ({movements.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => openAdjustFor()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
          >
            <PlusCircle className="h-4 w-4" /> Stock Adjustment
          </button>
        </div>
      </div>

      {/* Valuation Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs text-[#64748B]">Total Units on Hand</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#102A43] tabular-nums sm:text-2xl">{valuation.totalUnits}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs text-[#64748B]">Inventory Cost Valuation</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#005EB8] tabular-nums sm:text-2xl">{formatINR(valuation.costValue)}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs text-[#64748B]">Estimated Wholesale Value</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#00C853] tabular-nums sm:text-2xl">{formatINR(valuation.wholesaleValue)}</p>
        </div>
      </div>

      {tab === 'stock' ? (
        <div className="space-y-3">
          <div className="scrollbar-transparent flex gap-2 overflow-x-auto pb-1">
            {([
              ['all', `All Products (${products.length})`],
              ['low', 'Low Stock Alerts'],
              ['out', 'Out of Stock'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium ${
                  filterMode === key ? 'border-[#005EB8] bg-sky-50 text-[#005EB8]' : 'border-[#E2E8F0] bg-white text-[#64748B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            {/* Mobile Cards */}
            <div className="divide-y divide-[#E2E8F0] md:hidden">
              {visibleProducts.map((p) => {
                const qty = Number(p['current_stock']);
                const min = Number(p['min_stock_level']);
                const status = qty <= 0 ? 'Out of Stock' : qty <= min ? 'Low Stock' : 'In Stock';
                return (
                  <div key={String(p['id'])} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] font-semibold text-[#005EB8]">{String(p['sku'])}</span>
                        <p className="font-heading text-sm font-semibold text-[#102A43]">{String(p['name'])}</p>
                        <p className="text-xs text-[#64748B]">{String(p['category_name'] || '—')}</p>
                      </div>
                      <StatusLabel status={status} />
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#F8FBFD] p-2.5 text-xs">
                      <div>
                        <span className="text-[#64748B]">Stock: </span>
                        <span className="font-mono font-bold text-[#102A43] tabular-nums">{qty} {String(p['unit'])}</span>
                        <span className="ml-1.5 text-[#94A3B8]">(Min: {min})</span>
                      </div>
                      <span className="font-mono font-semibold text-[#102A43] tabular-nums">
                        {formatINR(Math.max(0, qty) * Number(p['purchase_price'] ?? 0))}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAdjustFor(Number(p['id']))}
                      className="min-h-[38px] w-full rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#102A43]"
                    >
                      Adjust Stock
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Tablet & Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3">SKU</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 text-right">Current Stock</th>
                    <th className="px-4 py-3 text-right">Min Level</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Stock Value</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {visibleProducts.map((p) => {
                    const qty = Number(p['current_stock']);
                    const min = Number(p['min_stock_level']);
                    const status = qty <= 0 ? 'Out of Stock' : qty <= min ? 'Low Stock' : 'In Stock';
                    return (
                      <tr key={String(p['id'])} className="hover:bg-[#F8FBFD]">
                        <td className="px-4 py-3 font-mono text-xs text-[#005EB8]">{String(p['sku'])}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#102A43]">{String(p['name'])}</div>
                          <div className="text-xs text-[#64748B]">{String(p['category_name'] || '—')}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                          {qty} {String(p['unit'])}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#64748B] tabular-nums">{min}</td>
                        <td className="px-4 py-3"><StatusLabel status={status} /></td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {formatINR(Math.max(0, qty) * Number(p['purchase_price'] ?? 0))}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openAdjustFor(Number(p['id']))}
                            className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium hover:bg-white"
                          >
                            Adjust Stock
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          {/* Mobile Movements List */}
          <div className="divide-y divide-[#E2E8F0] md:hidden">
            {movements.map((m) => (
              <div key={String(m['id'])} className="space-y-1.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-heading text-sm font-semibold text-[#102A43]">{String(m['product_name'])}</p>
                    <p className="font-mono text-[11px] text-[#64748B]">{String(m['sku'])} · {String(m['created_at']).slice(0, 16)}</p>
                  </div>
                  <span className={`shrink-0 font-mono text-sm font-bold tabular-nums ${Number(m['quantity']) >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                    {Number(m['quantity']) >= 0 ? `+${String(m['quantity'])}` : String(m['quantity'])}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                  <span className="font-semibold text-[#102A43]">{String(m['transaction_type'])}</span>
                  <span className="font-mono tabular-nums">{String(m['previous_stock'])} → {String(m['updated_stock'])}</span>
                </div>
                <p className="text-xs text-[#64748B]">
                  {String(m['reason'])}{m['reference_number'] ? ` (${String(m['reference_number'])})` : ''} · {String(m['user_name'] || 'System')}
                </p>
              </div>
            ))}
          </div>

          {/* Tablet & Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Delta</th>
                  <th className="px-4 py-3 text-right">Prev → New</th>
                  <th className="px-4 py-3">Reason / Reference</th>
                  <th className="px-4 py-3">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {movements.map((m) => (
                  <tr key={String(m['id'])} className="hover:bg-[#F8FBFD]">
                    <td className="px-4 py-3 font-mono text-xs text-[#64748B]">{String(m['created_at']).slice(0, 16)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#102A43]">{String(m['product_name'])}</div>
                      <div className="font-mono text-xs text-[#64748B]">{String(m['sku'])}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">{String(m['transaction_type'])}</td>
                    <td className={`px-4 py-3 text-right font-mono text-xs font-bold tabular-nums ${Number(m['quantity']) >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                      {Number(m['quantity']) >= 0 ? `+${String(m['quantity'])}` : String(m['quantity'])}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {String(m['previous_stock'])} → {String(m['updated_stock'])}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">
                      {String(m['reason'])}
                      {m['reference_number'] ? ` (${String(m['reference_number'])})` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#64748B]">{String(m['user_name'] || 'System')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={adjustOpen} onClose={() => setAdjustOpen(false)} title="Record Stock Movement" maxWidth="max-w-md">
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Product *</label>
            <select
              required
              value={adjustForm.product_id}
              onChange={(e) => setAdjustForm((p) => ({ ...p, product_id: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            >
              {products.map((p) => (
                <option key={String(p['id'])} value={String(p['id'])}>
                  {String(p['name'])} (Curr: {String(p['current_stock'])})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Transaction Type</label>
              <select
                value={adjustForm.transaction_type}
                onChange={(e) => setAdjustForm((p) => ({ ...p, transaction_type: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                <option value="Stock In">Stock In (+)</option>
                <option value="Stock Out">Stock Out (-)</option>
                <option value="Adjustment">Adjustment (+/-)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Quantity *</label>
              <input
                type="number"
                required
                value={adjustForm.quantity}
                onChange={(e) => setAdjustForm((p) => ({ ...p, quantity: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Reason (Mandatory) *</label>
            <input
              type="text"
              required
              value={adjustForm.reason}
              onChange={(e) => setAdjustForm((p) => ({ ...p, reason: e.target.value }))}
              placeholder="e.g., Physical stock count, Damaged unit, Opening stock"
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Reference Number (Optional)</label>
            <input
              type="text"
              value={adjustForm.reference_number}
              onChange={(e) => setAdjustForm((p) => ({ ...p, reference_number: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjustOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">
              {saving ? 'Updating...' : 'Save Adjustment'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
