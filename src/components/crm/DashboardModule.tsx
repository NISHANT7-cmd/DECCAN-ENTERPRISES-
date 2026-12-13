import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  FileText,
  IndianRupee,
  Package,
  ShoppingBag,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { adminFetch, formatDate, formatINR } from '../../lib/api.ts';
import { LoadingPanel, StatusLabel } from '../ui/SharedUI.tsx';

interface DashboardProps {
  onNavigateModule: (moduleKey: string) => void;
}

interface DashboardPayload {
  stats: {
    totalRevenue: number;
    monthlyRevenue: number;
    totalSales: number;
    totalCustomers: number;
    newCustomers: number;
    totalLeads: number;
    pendingLeads: number;
    convertedLeads: number;
    pendingQuotations: number;
    approvedQuotations: number;
    totalOrders: number;
    pendingOrders: number;
    completedOrders: number;
    outstandingPayments: number;
    lowStockProducts: number;
    outOfStockProducts: number;
  };
  charts: {
    revenueTrend: Array<{ period: string; revenue: number; collected: number; invoice_count: number }>;
    salesPerformance: Array<{ date: string; orders: number; total: number }>;
    leadPipeline: Array<{ status: string; count: number }>;
    bestSellingProducts: Array<{ name: string; quantity_sold: number; revenue: number }>;
    categoryPerformance: Array<{ category: string; product_count: number; revenue: number }>;
    paymentStatusOverview: Array<{ status: string; count: number; total: number }>;
  };
  lists: {
    recentOrders: Array<Record<string, unknown>>;
    recentEnquiries: Array<Record<string, unknown>>;
    lowStockList: Array<Record<string, unknown>>;
    recentActivities: Array<Record<string, unknown>>;
    upcomingFollowups: Array<Record<string, unknown>>;
  };
}

const CHART_COLORS = ['#005EB8', '#00B4DB', '#00C853', '#F59E0B', '#64748B', '#EF4444'];

export const DashboardModule: React.FC<DashboardProps> = ({ onNavigateModule }) => {
  const [range, setRange] = useState<'7d' | '30d' | '90d' | '365d' | 'all'>('30d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DashboardPayload | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    adminFetch<DashboardPayload>(`/api/admin/dashboard?range=${range}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range]);

  if (loading && !data) return <LoadingPanel label="Calculating real-time business metrics..." />;
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">{error}</div>
    );
  }
  if (!data) return null;

  const s = data.stats;

  const statCards: Array<{
    label: string;
    value: string | number;
    module: string;
    icon: React.ReactNode;
    accent?: string;
  }> = [
    { label: 'Total Revenue', value: formatINR(s.totalRevenue), module: 'invoices', icon: <IndianRupee className="h-4 w-4 text-[#005EB8]" /> },
    { label: 'Monthly Revenue', value: formatINR(s.monthlyRevenue), module: 'reports', icon: <TrendingUp className="h-4 w-4 text-[#00B4DB]" /> },
    { label: 'Total Sales Orders', value: s.totalSales, module: 'orders', icon: <ShoppingBag className="h-4 w-4 text-[#005EB8]" /> },
    { label: 'Outstanding Payments', value: formatINR(s.outstandingPayments), module: 'payments', icon: <CreditCard className="h-4 w-4 text-[#F59E0B]" />, accent: s.outstandingPayments > 0 ? 'text-[#F59E0B]' : undefined },
    { label: 'Total Customers', value: s.totalCustomers, module: 'customers', icon: <Users className="h-4 w-4 text-[#005EB8]" /> },
    { label: 'New Customers (Month)', value: s.newCustomers, module: 'customers', icon: <UserPlus className="h-4 w-4 text-[#00C853]" /> },
    { label: 'Total Leads', value: s.totalLeads, module: 'leads', icon: <ClipboardList className="h-4 w-4 text-[#005EB8]" /> },
    { label: 'Pending Leads', value: s.pendingLeads, module: 'leads', icon: <CalendarClock className="h-4 w-4 text-[#F59E0B]" /> },
    { label: 'Converted Leads', value: s.convertedLeads, module: 'leads', icon: <CheckCircle2 className="h-4 w-4 text-[#22C55E]" /> },
    { label: 'Pending Quotations', value: s.pendingQuotations, module: 'quotations', icon: <FileText className="h-4 w-4 text-[#00B4DB]" /> },
    { label: 'Approved Quotations', value: s.approvedQuotations, module: 'quotations', icon: <CheckCircle2 className="h-4 w-4 text-[#22C55E]" /> },
    { label: 'Total Orders', value: s.totalOrders, module: 'orders', icon: <ShoppingBag className="h-4 w-4 text-[#102A43]" /> },
    { label: 'Pending Orders', value: s.pendingOrders, module: 'orders', icon: <CalendarClock className="h-4 w-4 text-[#F59E0B]" /> },
    { label: 'Completed Orders', value: s.completedOrders, module: 'orders', icon: <CheckCircle2 className="h-4 w-4 text-[#22C55E]" /> },
    { label: 'Low Stock Products', value: s.lowStockProducts, module: 'inventory', icon: <AlertTriangle className="h-4 w-4 text-[#F59E0B]" />, accent: s.lowStockProducts > 0 ? 'text-[#F59E0B]' : undefined },
    { label: 'Out-of-Stock Products', value: s.outOfStockProducts, module: 'inventory', icon: <Package className="h-4 w-4 text-[#EF4444]" />, accent: s.outOfStockProducts > 0 ? 'text-[#EF4444]' : undefined },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Date Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Owner Executive Dashboard</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Live metrics calculated directly from database orders, invoices, payments, leads, and inventory.
          </p>
        </div>
        <div className="scrollbar-transparent flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white p-1">
          {([
            ['7d', '7 Days'],
            ['30d', '30 Days'],
            ['90d', '90 Days'],
            ['365d', '1 Year'],
            ['all', 'All Time'],
          ] as const).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setRange(val)}
              className={`min-h-[36px] shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                range === val ? 'bg-[#005EB8] text-white' : 'text-[#64748B] hover:text-[#102A43]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 16 Interactive KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
        {statCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigateModule(card.module)}
            className="group flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-3 text-left transition-colors hover:border-[#005EB8] sm:p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-[11px] font-medium leading-snug text-[#64748B] sm:text-xs">{card.label}</span>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F8FBFD] border border-[#E2E8F0]">
                {card.icon}
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-1 sm:mt-3">
              <span className={`font-heading text-base font-bold tabular-nums sm:text-xl truncate ${card.accent || 'text-[#102A43]'}`}>
                {card.value}
              </span>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-[#94A3B8] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#005EB8]" />
            </div>
          </button>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <h2 className="font-heading text-base font-semibold text-[#102A43]">Revenue & Cash Collected</h2>
          <p className="text-xs text-[#64748B]">Invoiced revenue vs actual payments collected</p>
          <div className="mt-4 h-60 sm:h-64">
            {data.charts.revenueTrend.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[#94A3B8]">
                No invoice records in this period yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.revenueTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="revenue" name="Invoiced (₹)" fill="#005EB8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="collected" name="Collected (₹)" fill="#00C853" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <h2 className="font-heading text-base font-semibold text-[#102A43]">Sales Order Trends</h2>
          <p className="text-xs text-[#64748B]">Daily sales order volume and total order value</p>
          <div className="mt-4 h-60 sm:h-64">
            {data.charts.salesPerformance.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[#94A3B8]">
                No sales orders recorded in this period yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.charts.salesPerformance}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="total" name="Order Value (₹)" stroke="#00B4DB" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <h2 className="font-heading text-base font-semibold text-[#102A43]">Lead Conversion Pipeline</h2>
          <p className="text-xs text-[#64748B]">Distribution of leads across sales stages</p>
          <div className="mt-4 h-60 sm:h-64">
            {data.charts.leadPipeline.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[#94A3B8]">
                No leads recorded yet. Enquiries from the website appear here automatically.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.leadPipeline} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis dataKey="status" type="category" width={95} tick={{ fontSize: 11, fill: '#102A43' }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Leads" fill="#005EB8" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <h2 className="font-heading text-base font-semibold text-[#102A43]">Category & Payment Distribution</h2>
          <p className="text-xs text-[#64748B]">Catalog product distribution and invoice payment statuses</p>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:h-64 sm:grid-cols-2 sm:gap-2">
            <div className="h-48 sm:h-full">
              <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.charts.categoryPerformance}
                  dataKey="product_count"
                  nameKey="category"
                  cx="50%"
                  cy="50%"
                  outerRadius={70}
                  label={({ name }) => String(name).split(' ')[0]}
                >
                  {data.charts.categoryPerformance.map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="h-48 sm:h-full">
              <ResponsiveContainer width="100%" height="100%">
              {data.charts.paymentStatusOverview.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center text-xs text-[#94A3B8]">
                  No invoices issued yet
                </div>
              ) : (
                <PieChart>
                  <Pie
                    data={data.charts.paymentStatusOverview}
                    dataKey="count"
                    nameKey="status"
                    cx="50%"
                    cy="50%"
                    innerRadius={35}
                    outerRadius={70}
                  >
                    {data.charts.paymentStatusOverview.map((_, idx) => (
                      <Cell key={idx} fill={CHART_COLORS[(idx + 2) % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              )}
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Operational Lists */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-heading text-base font-semibold text-[#102A43]">Recent Customer Enquiries</h3>
            <button type="button" onClick={() => onNavigateModule('leads')} className="shrink-0 text-xs font-semibold text-[#005EB8] hover:underline">
              Open Leads
            </button>
          </div>
          <div className="mt-4 space-y-3">
            {data.lists.recentEnquiries.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#94A3B8]">No customer enquiries yet.</p>
            ) : (
              data.lists.recentEnquiries.map((lead) => (
                <div key={String(lead['id'])} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3 last:border-none last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#102A43]">
                      {String(lead['customer_name'])} · <span className="font-mono text-xs text-[#64748B]">{String(lead['lead_code'])}</span>
                    </p>
                    <p className="truncate text-xs text-[#64748B]">{String(lead['interested_products'] || lead['source'])}</p>
                  </div>
                  <StatusLabel status={String(lead['status'])} />
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-heading text-base font-semibold text-[#102A43]">Low Stock & Reorder Alerts</h3>
            <button type="button" onClick={() => onNavigateModule('inventory')} className="shrink-0 text-xs font-semibold text-[#005EB8] hover:underline">
              Open Inventory
            </button>
          </div>
          <div className="mt-4 space-y-3">
            {data.lists.lowStockList.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#94A3B8]">All active products are above minimum stock levels.</p>
            ) : (
              data.lists.lowStockList.map((p) => (
                <div key={String(p['id'])} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3 last:border-none last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[#102A43]">{String(p['name'])}</p>
                    <p className="text-xs text-[#64748B]">
                      SKU: <span className="font-mono">{String(p['sku'])}</span> · Min: {String(p['min_stock_level'])} {String(p['unit'])}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-bold text-[#EF4444] tabular-nums">
                    {String(p['current_stock'])} {String(p['unit'])}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-heading text-base font-semibold text-[#102A43]">Recent Sales Orders</h3>
            <button type="button" onClick={() => onNavigateModule('orders')} className="shrink-0 text-xs font-semibold text-[#005EB8] hover:underline">
              View All Orders
            </button>
          </div>
          <div className="mt-4 space-y-3">
            {data.lists.recentOrders.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#94A3B8]">No sales orders created yet.</p>
            ) : (
              data.lists.recentOrders.map((ord) => (
                <div key={String(ord['id'])} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3 last:border-none last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#102A43]">
                      <span className="font-mono">{String(ord['order_number'])}</span> · {String(ord['customer_name'])}
                    </p>
                    <p className="text-xs text-[#64748B]">{formatDate(String(ord['order_date']))}</p>
                  </div>
                  <div className="flex items-center gap-2.5 ml-auto">
                    <span className="font-mono text-sm font-semibold tabular-nums">{formatINR(Number(ord['total_amount']))}</span>
                    <StatusLabel status={String(ord['status'])} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-heading text-base font-semibold text-[#102A43]">Upcoming Follow-ups & Activities</h3>
            <button type="button" onClick={() => onNavigateModule('followups')} className="shrink-0 text-xs font-semibold text-[#005EB8] hover:underline">
              Open Follow-ups
            </button>
          </div>
          <div className="mt-4 space-y-3">
            {data.lists.upcomingFollowups.length === 0 && data.lists.recentActivities.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#94A3B8]">No pending follow-ups or activities yet.</p>
            ) : (
              <>
                {data.lists.upcomingFollowups.slice(0, 4).map((fu) => (
                  <div key={`fu-${String(fu['id'])}`} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#102A43]">
                        Follow-up: {String(fu['lead_name'] || fu['customer_name'] || 'Contact')}
                      </p>
                      <p className="truncate text-xs text-[#64748B]">{String(fu['notes'] || 'Scheduled follow-up')}</p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-[#005EB8]">{formatDate(String(fu['scheduled_at']))}</span>
                  </div>
                ))}
                {data.lists.recentActivities.slice(0, 4).map((act) => (
                  <div key={`act-${String(act['id'])}`} className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span className="min-w-0 truncate">
                      <strong className="text-[#102A43]">{String(act['action'])}</strong> · {String(act['details'] || act['entity_type'])}
                    </span>
                    <span className="shrink-0 font-mono">{String(act['created_at']).slice(0, 10)}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
