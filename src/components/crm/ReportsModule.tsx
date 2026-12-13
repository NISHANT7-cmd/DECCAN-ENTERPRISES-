import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, Plus } from 'lucide-react';
import { adminFetch, downloadCSV, downloadExcelXml, formatINR } from '../../lib/api.ts';
import { generateReportPdf, type PdfBusinessProfile } from '../../lib/pdf.ts';
import { LoadingPanel, Modal } from '../ui/SharedUI.tsx';

interface ReportsModuleProps {
  businessProfile: PdfBusinessProfile;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const ReportsModule: React.FC<ReportsModuleProps> = ({ businessProfile, onNotify }) => {
  const [from, setFrom] = useState(new Date(new Date().getFullYear(), 0, 1).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<{
    financial: {
      invoicedRevenue: number;
      cashReceived: number;
      outstandingReceivables: number;
      purchaseExpenses: number;
      operatingExpenses: number;
      estimatedCogs: number;
      estimatedGrossProfit: number;
    };
    customerSales: Array<Record<string, unknown>>;
    productSales: Array<Record<string, unknown>>;
    leadSummary: Array<Record<string, unknown>>;
    inventorySummary: Array<Record<string, unknown>>;
  } | null>(null);

  const [expOpen, setExpOpen] = useState(false);
  const [expForm, setExpForm] = useState({ title: '', category: 'Logistics', amount: 0, expense_date: new Date().toISOString().slice(0, 10), notes: '' });

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<NonNullable<typeof report>>(`/api/admin/reports?from=${from}&to=${to}`);
      setReport(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load reports', true);
    } finally {
      setLoading(false);
    }
  }, [from, to, onNotify]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/expenses', { method: 'POST', body: JSON.stringify(expForm) });
      onNotify('Expense recorded');
      setExpOpen(false);
      setExpForm({ title: '', category: 'Logistics', amount: 0, expense_date: new Date().toISOString().slice(0, 10), notes: '' });
      loadReports();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save expense', true);
    }
  };

  if (loading || !report) return <LoadingPanel label="Compiling financial and operational reports..." />;

  const f = report.financial;

  const exportSales = (fmt: 'pdf' | 'csv' | 'xls') => {
    const headers = ['Customer Code', 'Name', 'Organization', 'Type', 'Orders', 'Total Sales (INR)'];
    const rows = report.customerSales.map((c) => [
      String(c['customer_code']),
      String(c['name']),
      String(c['organization_name'] || ''),
      String(c['customer_type']),
      Number(c['order_count']),
      Number(c['total_sales']),
    ]);
    if (fmt === 'pdf') generateReportPdf('Customer Sales Report', headers, rows, businessProfile);
    if (fmt === 'csv') downloadCSV('deccan_customer_sales', headers, rows);
    if (fmt === 'xls') downloadExcelXml('deccan_customer_sales', 'CustomerSales', headers, rows);
  };

  const exportInventory = (fmt: 'pdf' | 'csv' | 'xls') => {
    const headers = ['Code', 'Product Name', 'SKU', 'Current Stock', 'Min Level', 'Purchase Rate', 'Cost Value'];
    const rows = report.inventorySummary.map((i) => [
      String(i['product_code']),
      String(i['name']),
      String(i['sku']),
      Number(i['current_stock']),
      Number(i['min_stock_level']),
      Number(i['purchase_price']),
      Number(i['stock_cost_value']),
    ]);
    if (fmt === 'pdf') generateReportPdf('Inventory Valuation Report', headers, rows, businessProfile);
    if (fmt === 'csv') downloadCSV('deccan_inventory_valuation', headers, rows);
    if (fmt === 'xls') downloadExcelXml('deccan_inventory_valuation', 'Inventory', headers, rows);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Reports & Financial Analytics</h1>
          <p className="text-xs text-[#64748B] sm:text-sm">
            Real-time breakdown clearly separating Invoiced Revenue, Cash Received, Purchase Spend, and Estimated Gross Profit.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="min-w-[130px] flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs sm:flex-none" />
          <span className="text-xs text-[#64748B]">to</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="min-w-[130px] flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs sm:flex-none" />
          <button type="button" onClick={() => setExpOpen(true)} className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#102A43] sm:w-auto">
            <Plus className="h-3.5 w-3.5" /> Record Expense
          </button>
        </div>
      </div>

      {/* Clear Financial Distinction Cards */}
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Invoiced Revenue (Accrual)</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#005EB8] tabular-nums sm:text-2xl">{formatINR(f.invoicedRevenue)}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Cash & Payments Received</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#22C55E] tabular-nums sm:text-2xl">{formatINR(f.cashReceived)}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Outstanding Customer Receivables</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#EF4444] tabular-nums sm:text-2xl">{formatINR(f.outstandingReceivables)}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Purchase Order Spend</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#102A43] tabular-nums sm:text-2xl">{formatINR(f.purchaseExpenses)}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Operating Expenses</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#F59E0B] tabular-nums sm:text-2xl">{formatINR(f.operatingExpenses)}</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <p className="text-xs text-[#64748B]">Estimated Gross Profit (Revenue − COGS − Expenses)</p>
          <p className="mt-1 font-heading text-xl font-bold text-[#00B4DB] tabular-nums sm:text-2xl">{formatINR(f.estimatedGrossProfit)}</p>
        </div>
      </div>

      {/* Customer Sales Table */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-base font-semibold text-[#102A43]">Customer-Wise Sales Summary</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => exportSales('pdf')} className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium"><FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> PDF</button>
            <button type="button" onClick={() => exportSales('csv')} className="min-h-[34px] rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium">CSV</button>
            <button type="button" onClick={() => exportSales('xls')} className="min-h-[34px] rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium">Excel</button>
          </div>
        </div>
        {report.customerSales.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#94A3B8]">No customer sales recorded in the selected date range.</p>
        ) : (
          <>
            <div className="space-y-2.5 md:hidden">
              {report.customerSales.map((c, i) => (
                <div key={i} className="rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-[#005EB8]">{String(c['customer_code'])}</span>
                      <p className="truncate text-sm font-semibold text-[#102A43]">
                        {String(c['name'])} {c['organization_name'] ? `(${String(c['organization_name'])})` : ''}
                      </p>
                      <p className="text-xs text-[#64748B]">{String(c['customer_type'])}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-sm font-bold text-[#102A43] tabular-nums">{formatINR(Number(c['total_sales']))}</p>
                      <p className="font-mono text-[11px] text-[#64748B]">{String(c['order_count'])} orders</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E2E8F0] text-xs text-[#64748B]">
                  <tr>
                    <th className="py-2 pr-3">Code</th><th className="py-2 pr-3">Customer</th><th className="py-2 pr-3">Type</th><th className="py-2 text-right">Orders</th><th className="py-2 text-right">Total Sales</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {report.customerSales.map((c, i) => (
                    <tr key={i}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-[#005EB8]">{String(c['customer_code'])}</td>
                      <td className="py-2.5 pr-3 font-medium">{String(c['name'])} {c['organization_name'] ? `(${String(c['organization_name'])})` : ''}</td>
                      <td className="py-2.5 pr-3 text-xs text-[#64748B]">{String(c['customer_type'])}</td>
                      <td className="py-2.5 text-right font-mono text-xs">{String(c['order_count'])}</td>
                      <td className="py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatINR(Number(c['total_sales']))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Inventory Valuation Report */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-heading text-base font-semibold text-[#102A43]">Inventory Valuation Report</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => exportInventory('pdf')} className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium"><FileDown className="h-3.5 w-3.5 text-[#005EB8]" /> PDF</button>
            <button type="button" onClick={() => exportInventory('csv')} className="min-h-[34px] rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium">CSV</button>
            <button type="button" onClick={() => exportInventory('xls')} className="min-h-[34px] rounded border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium">Excel</button>
          </div>
        </div>
        <div className="space-y-2.5 md:hidden">
          {report.inventorySummary.map((i, idx) => (
            <div key={idx} className="rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono text-[11px] font-semibold text-[#005EB8]">{String(i['sku'])}</span>
                  <p className="truncate text-sm font-semibold text-[#102A43]">{String(i['name'])}</p>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    Stock: <strong className="font-mono text-[#102A43]">{String(i['current_stock'])}</strong> · Rate:{' '}
                    <span className="font-mono">{formatINR(Number(i['purchase_price']))}</span>
                  </p>
                </div>
                <p className="shrink-0 font-mono text-sm font-bold text-[#102A43] tabular-nums">
                  {formatINR(Number(i['stock_cost_value']))}
                </p>
              </div>
            </div>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E2E8F0] text-xs text-[#64748B]">
              <tr><th className="py-2 pr-3">SKU</th><th className="py-2 pr-3">Product</th><th className="py-2 text-right">Stock</th><th className="py-2 text-right">Cost Rate</th><th className="py-2 text-right">Stock Cost Value</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {report.inventorySummary.map((i, idx) => (
                <tr key={idx}>
                  <td className="py-2 pr-3 font-mono text-xs text-[#005EB8]">{String(i['sku'])}</td>
                  <td className="py-2 pr-3 font-medium">{String(i['name'])}</td>
                  <td className="py-2 text-right font-mono text-xs tabular-nums">{String(i['current_stock'])}</td>
                  <td className="py-2 text-right font-mono text-xs tabular-nums">{formatINR(Number(i['purchase_price']))}</td>
                  <td className="py-2 text-right font-mono text-xs font-semibold tabular-nums">{formatINR(Number(i['stock_cost_value']))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="Record Business Expense" maxWidth="max-w-md">
        <form onSubmit={handleAddExpense} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Expense Title *</label>
            <input type="text" required value={expForm.title} onChange={(e) => setExpForm((p) => ({ ...p, title: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Category</label>
              <select value={expForm.category} onChange={(e) => setExpForm((p) => ({ ...p, category: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm">
                <option value="Logistics">Logistics & Freight</option>
                <option value="Rent">Warehouse Rent</option>
                <option value="Utilities">Utilities</option>
                <option value="Salaries">Salaries</option>
                <option value="Operations">Operations</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Amount (₹) *</label>
              <input type="number" step="0.01" min={1} required value={expForm.amount} onChange={(e) => setExpForm((p) => ({ ...p, amount: Number(e.target.value) }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Date</label>
            <input type="date" value={expForm.expense_date} onChange={(e) => setExpForm((p) => ({ ...p, expense_date: e.target.value }))} className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm" />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setExpOpen(false)} className="min-h-[42px] rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm sm:min-h-0">Cancel</button>
            <button type="submit" className="min-h-[42px] rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white sm:min-h-0">Save Expense</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
