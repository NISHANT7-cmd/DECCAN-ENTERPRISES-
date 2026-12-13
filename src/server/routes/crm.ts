import { Router } from 'express';
import { z } from 'zod';
import {
  escapeRegex,
  findDocs,
  findOneDoc,
  insertDoc,
  logAudit,
  nextSequentialCode,
  nowIso,
  updateManyDocs,
  updateOneDoc,
  withStoreTransaction,
} from '../store.ts';
import { type AuthRequest, asyncHandler, requireAuth, requirePermission } from '../auth.ts';

const router = Router();
router.use(requireAuth);

// --- DASHBOARD ANALYTICS (100% REAL DATABASE RECORDS) ---
router.get(
  '/dashboard',
  requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const range = String(req.query['range'] ?? '30d');
    const daysMap: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '365d': 365, all: 3650 };
    const days = daysMap[range] ?? 30;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);

    const [
      invoices,
      orders,
      orderItems,
      customers,
      leads,
      quotations,
      products,
      categories,
      auditLogs,
      followups,
    ] = await Promise.all([
      findDocs('invoices'),
      findDocs('sales_orders', {}, { sort: { id: -1 } }),
      findDocs('sales_order_items'),
      findDocs('customers'),
      findDocs('leads', {}, { sort: { id: -1 } }),
      findDocs('quotations'),
      findDocs('products'),
      findDocs('product_categories'),
      findDocs('audit_logs', {}, { sort: { id: -1 }, limit: 10 }),
      findDocs('lead_followups', { status: { $ne: 'Completed' } }, { sort: { scheduled_at: 1 }, limit: 8 }),
    ]);

    const activeInvoices = invoices.filter((i) => String(i['status']) !== 'Cancelled');
    const revTotal = activeInvoices.reduce((s, i) => s + Number(i['grand_total'] ?? 0), 0);
    const revMonthly = activeInvoices
      .filter((i) => String(i['issue_date'] ?? '') >= monthStart)
      .reduce((s, i) => s + Number(i['grand_total'] ?? 0), 0);

    const totalSalesCount = orders.filter((o) => String(o['status']) !== 'Cancelled').length;
    const activeCustomers = customers.filter((c) => Number(c['is_archived'] ?? 0) === 0);
    const totalCustomers = activeCustomers.length;
    const newCustomers = activeCustomers.filter((c) => String(c['created_at'] ?? '').slice(0, 10) >= monthStart).length;

    const totalLeads = leads.length;
    const pendingLeads = leads.filter((l) => !['Converted', 'Lost'].includes(String(l['status']))).length;
    const convertedLeads = leads.filter((l) => String(l['status']) === 'Converted').length;

    const pendingQuotations = quotations.filter((q) => ['Draft', 'Sent', 'Viewed'].includes(String(q['status']))).length;
    const approvedQuotations = quotations.filter((q) =>
      ['Accepted', 'Converted to Order'].includes(String(q['status'])),
    ).length;

    const totalOrders = orders.length;
    const pendingOrders = orders.filter((o) =>
      ['Pending', 'Confirmed', 'Processing', 'Ready for Dispatch'].includes(String(o['status'])),
    ).length;
    const completedOrders = orders.filter((o) => String(o['status']) === 'Delivered').length;

    const outstandingPayments = invoices
      .filter((i) => !['Cancelled', 'Paid'].includes(String(i['status'])))
      .reduce((s, i) => s + Number(i['outstanding_amount'] ?? 0), 0);

    const activeProducts = products.filter((p) => String(p['visibility']) !== 'Archived');
    const lowStockProducts = activeProducts.filter(
      (p) => Number(p['current_stock'] ?? 0) > 0 && Number(p['current_stock'] ?? 0) <= Number(p['min_stock_level'] ?? 0),
    ).length;
    const outOfStockProducts = activeProducts.filter((p) => Number(p['current_stock'] ?? 0) <= 0).length;

    // Revenue Trend
    const revByMonth = new Map<string, { period: string; revenue: number; collected: number; invoice_count: number }>();
    for (const inv of activeInvoices) {
      const issueDate = String(inv['issue_date'] ?? '');
      if (issueDate < cutoff) continue;
      const period = issueDate.slice(0, 7);
      const cur = revByMonth.get(period) ?? { period, revenue: 0, collected: 0, invoice_count: 0 };
      cur.revenue += Number(inv['grand_total'] ?? 0);
      cur.collected += Number(inv['amount_paid'] ?? 0);
      cur.invoice_count += 1;
      revByMonth.set(period, cur);
    }
    const revenueTrend = Array.from(revByMonth.values()).sort((a, b) => a.period.localeCompare(b.period));

    // Sales Performance
    const salesByDate = new Map<string, { date: string; orders: number; total: number }>();
    const nonCancelledOrderIds = new Set<number>();
    const cutoffOrderIds = new Set<number>();
    for (const o of orders) {
      if (String(o['status']) === 'Cancelled') continue;
      const oid = Number(o['id']);
      nonCancelledOrderIds.add(oid);
      const orderDate = String(o['order_date'] ?? '');
      if (orderDate >= cutoff) {
        cutoffOrderIds.add(oid);
        const cur = salesByDate.get(orderDate) ?? { date: orderDate, orders: 0, total: 0 };
        cur.orders += 1;
        cur.total += Number(o['total_amount'] ?? 0);
        salesByDate.set(orderDate, cur);
      }
    }
    const salesPerformance = Array.from(salesByDate.values()).sort((a, b) => a.date.localeCompare(b.date));

    // Lead Pipeline
    const leadPipeMap = new Map<string, number>();
    for (const l of leads) {
      const st = String(l['status'] ?? 'New Lead');
      leadPipeMap.set(st, (leadPipeMap.get(st) ?? 0) + 1);
    }
    const leadPipeline = Array.from(leadPipeMap.entries()).map(([status, count]) => ({ status, count }));

    // Best Selling Products
    const prodSalesMap = new Map<string, { name: string; quantity_sold: number; revenue: number }>();
    const itemRevenueByProductId = new Map<number, number>();
    for (const soi of orderItems) {
      const oid = Number(soi['order_id']);
      if (soi['product_id']) {
        const pid = Number(soi['product_id']);
        itemRevenueByProductId.set(pid, (itemRevenueByProductId.get(pid) ?? 0) + Number(soi['line_total'] ?? 0));
      }
      if (!cutoffOrderIds.has(oid)) continue;
      const name = String(soi['product_name'] ?? 'Product');
      const cur = prodSalesMap.get(name) ?? { name, quantity_sold: 0, revenue: 0 };
      cur.quantity_sold += Number(soi['quantity'] ?? 0);
      cur.revenue += Number(soi['line_total'] ?? 0);
      prodSalesMap.set(name, cur);
    }
    const bestSellingProducts = Array.from(prodSalesMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    // Category Performance
    const categoryPerformance = categories
      .map((pc) => {
        const cid = Number(pc['id']);
        const catProds = products.filter((p) => Number(p['category_id']) === cid);
        const rev = catProds.reduce((s, p) => s + (itemRevenueByProductId.get(Number(p['id'])) ?? 0), 0);
        return {
          category: String(pc['name'] ?? 'Uncategorized'),
          product_count: catProds.length,
          revenue: rev,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.product_count - a.product_count);

    // Payment Status Overview
    const payStatusMap = new Map<string, { status: string; count: number; total: number }>();
    for (const inv of activeInvoices) {
      const st = String(inv['status'] ?? 'Issued');
      const cur = payStatusMap.get(st) ?? { status: st, count: 0, total: 0 };
      cur.count += 1;
      cur.total += Number(inv['grand_total'] ?? 0);
      payStatusMap.set(st, cur);
    }
    const paymentStatusOverview = Array.from(payStatusMap.values());

    // Lookups for recent lists
    const customerMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const leadMap = new Map(leads.map((l) => [Number(l['id']), l]));

    const recentOrders = orders.slice(0, 6).map((so) => {
      const cust = customerMap.get(Number(so['customer_id']));
      return {
        id: so['id'],
        order_number: so['order_number'],
        status: so['status'],
        payment_status: so['payment_status'],
        total_amount: so['total_amount'],
        order_date: so['order_date'],
        customer_name: cust?.['name'] ?? '',
        organization_name: cust?.['organization_name'] ?? '',
      };
    });

    const recentEnquiries = leads.slice(0, 6).map((l) => ({
      id: l['id'],
      lead_code: l['lead_code'],
      customer_name: l['customer_name'],
      organization_name: l['organization_name'],
      phone: l['phone'],
      interested_products: l['interested_products'],
      status: l['status'],
      source: l['source'],
      created_at: l['created_at'],
    }));

    const lowStockList = activeProducts
      .filter((p) => Number(p['current_stock'] ?? 0) <= Number(p['min_stock_level'] ?? 0))
      .sort((a, b) => Number(a['current_stock'] ?? 0) - Number(b['current_stock'] ?? 0))
      .slice(0, 8)
      .map((p) => ({
        id: p['id'],
        product_code: p['product_code'],
        name: p['name'],
        sku: p['sku'],
        current_stock: p['current_stock'],
        min_stock_level: p['min_stock_level'],
        unit: p['unit'],
      }));

    const recentActivities = auditLogs.map((a) => ({
      id: a['id'],
      user_email: a['user_email'],
      action: a['action'],
      entity_type: a['entity_type'],
      entity_id: a['entity_id'],
      details: a['details'],
      created_at: a['created_at'],
    }));

    const upcomingFollowups = followups.map((lf) => {
      const lead = lf['lead_id'] ? leadMap.get(Number(lf['lead_id'])) : undefined;
      const cust = lf['customer_id'] ? customerMap.get(Number(lf['customer_id'])) : undefined;
      return {
        id: lf['id'],
        scheduled_at: lf['scheduled_at'],
        status: lf['status'],
        notes: lf['notes'],
        lead_code: lead?.['lead_code'] ?? null,
        lead_name: lead?.['customer_name'] ?? null,
        customer_code: cust?.['customer_code'] ?? null,
        customer_name: cust?.['name'] ?? null,
      };
    });

    res.json({
      stats: {
        totalRevenue: revTotal,
        monthlyRevenue: revMonthly,
        totalSales: totalSalesCount,
        totalCustomers,
        newCustomers,
        totalLeads,
        pendingLeads,
        convertedLeads,
        pendingQuotations,
        approvedQuotations,
        totalOrders,
        pendingOrders,
        completedOrders,
        outstandingPayments,
        lowStockProducts,
        outOfStockProducts,
      },
      charts: {
        revenueTrend,
        salesPerformance,
        leadPipeline,
        bestSellingProducts,
        categoryPerformance,
        paymentStatusOverview,
      },
      lists: {
        recentOrders,
        recentEnquiries,
        lowStockList,
        recentActivities,
        upcomingFollowups,
      },
    });
  }),
);

// --- LEADS CRM ---
const leadSchema = z.object({
  customer_name: z.string().trim().min(2).max(120),
  organization_name: z.string().trim().max(160).optional().default(''),
  phone: z.string().trim().min(7).max(25),
  email: z.string().trim().email().or(z.literal('')).optional().default(''),
  location: z.string().trim().max(160).optional().default(''),
  interested_products: z.string().trim().max(500).optional().default(''),
  quantity_required: z.string().trim().max(100).optional().default(''),
  message: z.string().trim().max(1500).optional().default(''),
  source: z
    .enum(['Website Enquiry', 'WhatsApp', 'Phone Call', 'Direct Visit', 'Referral', 'Manual Entry', 'Other'])
    .optional()
    .default('Manual Entry'),
  status: z
    .enum(['New Lead', 'Contacted', 'Interested', 'Quotation Sent', 'Negotiation', 'Converted', 'Lost'])
    .optional()
    .default('New Lead'),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).optional().default('Medium'),
  assigned_user_id: z.number().int().positive().nullable().optional(),
  follow_up_date: z.string().trim().nullable().optional(),
  notes: z.string().trim().max(2000).optional().default(''),
});

router.get(
  '/leads',
  requirePermission('leads.manage'),
  asyncHandler(async (req, res) => {
    const search = String(req.query['search'] ?? '').trim();
    const status = String(req.query['status'] ?? '').trim();
    const source = String(req.query['source'] ?? '').trim();
    const priority = String(req.query['priority'] ?? '').trim();
    const page = Math.max(1, Number(req.query['page'] ?? 1));
    const limit = Math.min(100, Math.max(1, Number(req.query['limit'] ?? 25)));
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {};
    if (status) filter['status'] = status;
    if (source) filter['source'] = source;
    if (priority) filter['priority'] = priority;
    if (search) {
      const rx = escapeRegex(search);
      filter['$or'] = [
        { lead_code: rx },
        { customer_name: rx },
        { organization_name: rx },
        { phone: rx },
        { interested_products: rx },
      ];
    }

    const [allMatched, users] = await Promise.all([
      findDocs('leads', filter, { sort: { id: -1 } }),
      findDocs('users'),
    ]);
    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));
    const total = allMatched.length;
    const sliced = allMatched.slice(skip, skip + limit).map((l) => ({
      ...l,
      assigned_user_name: l['assigned_user_id'] ? userMap.get(Number(l['assigned_user_id'])) ?? null : null,
    }));

    res.json({ leads: sliced, total, page, limit });
  }),
);

router.post(
  '/leads',
  requirePermission('leads.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = leadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid lead payload' });
      return;
    }
    const d = parsed.data;
    const created = await withStoreTransaction(async () => {
      const leadCode = await nextSequentialCode('DE-LD-', 'leads');
      const now = nowIso();
      const lead = await insertDoc('leads', {
        lead_code: leadCode,
        customer_name: d.customer_name,
        organization_name: d.organization_name,
        phone: d.phone,
        email: d.email,
        location: d.location,
        interested_products: d.interested_products,
        quantity_required: d.quantity_required,
        message: d.message,
        source: d.source,
        status: d.status,
        priority: d.priority,
        assigned_user_id: d.assigned_user_id ?? req.authUser!.id,
        follow_up_date: d.follow_up_date ?? null,
        notes: d.notes,
        converted_customer_id: null,
        created_at: now,
        updated_at: now,
      });
      const id = Number(lead['id']);
      await insertDoc('lead_activities', {
        lead_id: id,
        user_id: req.authUser!.id,
        action: 'Lead Created',
        details: `Added via ${d.source} by ${req.authUser!.full_name}`,
        created_at: now,
      });
      await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_LEAD', 'leads', id, leadCode);
      return lead;
    });
    res.status(201).json({ lead: created });
  }),
);

router.get(
  '/leads/:id',
  requirePermission('leads.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    const lead = await findOneDoc('leads', { id });
    if (!lead) {
      res.status(404).json({ error: 'Lead not found' });
      return;
    }
    const [users, rawActivities, followups, communications] = await Promise.all([
      findDocs('users'),
      findDocs('lead_activities', { lead_id: id }, { sort: { id: -1 } }),
      findDocs('lead_followups', { lead_id: id }, { sort: { scheduled_at: -1 } }),
      findDocs('communications', { lead_id: id }, { sort: { communicated_at: -1 } }),
    ]);
    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));
    const leadOut = {
      ...lead,
      assigned_user_name: lead['assigned_user_id'] ? userMap.get(Number(lead['assigned_user_id'])) ?? null : null,
    };
    const activities = rawActivities.map((a) => ({
      ...a,
      user_name: a['user_id'] ? userMap.get(Number(a['user_id'])) ?? null : null,
    }));

    res.json({ lead: leadOut, activities, followups, communications });
  }),
);

router.patch(
  '/leads/:id',
  requirePermission('leads.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const existing = await findOneDoc('leads', { id });
    if (!existing) {
      res.status(404).json({ error: 'Lead not found' });
      return;
    }
    const partial = leadSchema.partial().safeParse(req.body);
    if (!partial.success) {
      res.status(400).json({ error: partial.error.issues[0]?.message ?? 'Invalid update payload' });
      return;
    }
    const d = partial.data;
    const updated = await withStoreTransaction(async () => {
      const now = nowIso();
      const updateFields = {
        customer_name: d.customer_name ?? existing['customer_name'],
        organization_name: d.organization_name ?? existing['organization_name'],
        phone: d.phone ?? existing['phone'],
        email: d.email ?? existing['email'],
        location: d.location ?? existing['location'],
        interested_products: d.interested_products ?? existing['interested_products'],
        quantity_required: d.quantity_required ?? existing['quantity_required'],
        message: d.message ?? existing['message'],
        source: d.source ?? existing['source'],
        status: d.status ?? existing['status'],
        priority: d.priority ?? existing['priority'],
        assigned_user_id: d.assigned_user_id !== undefined ? d.assigned_user_id : existing['assigned_user_id'],
        follow_up_date: d.follow_up_date !== undefined ? d.follow_up_date : existing['follow_up_date'],
        notes: d.notes ?? existing['notes'],
        updated_at: now,
      };
      await updateOneDoc('leads', { id }, updateFields);
      if (d.status && d.status !== existing['status']) {
        await insertDoc('lead_activities', {
          lead_id: id,
          user_id: req.authUser!.id,
          action: 'Status Changed',
          details: `${String(existing['status'])} → ${d.status}`,
          created_at: now,
        });
      }
      await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_LEAD', 'leads', id, `Status: ${String(updateFields.status)}`);
      return findOneDoc('leads', { id });
    });
    res.json({ lead: updated });
  }),
);

router.post(
  '/leads/:id/activities',
  requirePermission('leads.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const action = String(req.body?.action ?? 'Note Added').trim();
    const details = String(req.body?.details ?? '').trim();
    if (!details) {
      res.status(400).json({ error: 'Activity note is required' });
      return;
    }
    await insertDoc('lead_activities', {
      lead_id: id,
      user_id: req.authUser!.id,
      action,
      details,
      created_at: nowIso(),
    });
    res.status(201).json({ success: true });
  }),
);

router.post(
  '/leads/:id/convert',
  requirePermission('leads.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const customerType = String(req.body?.customer_type ?? 'Hospital');

    try {
      const result = await withStoreTransaction(async () => {
        const lead = await findOneDoc('leads', { id });
        if (!lead) throw new Error('LEAD_NOT_FOUND');

        if (lead['converted_customer_id']) {
          const existingCustomer = await findOneDoc('customers', { id: Number(lead['converted_customer_id']) });
          return { customer: existingCustomer, alreadyConverted: true };
        }

        const phoneDigits = String(lead['phone'] ?? '').replace(/\D/g, '').slice(-10);
        const email = String(lead['email'] ?? '').trim().toLowerCase();
        const activeCustomers = await findDocs('customers', { is_archived: 0 });
        let existingMatch = phoneDigits
          ? activeCustomers.find((c) => String(c['phone'] ?? '').replace(/\D/g, '').endsWith(phoneDigits))
          : undefined;
        if (!existingMatch && email) {
          existingMatch = activeCustomers.find((c) => String(c['email'] ?? '').trim().toLowerCase() === email);
        }

        let customerId: number;
        const now = nowIso();
        if (existingMatch && !req.body?.force_new) {
          customerId = Number(existingMatch['id']);
        } else {
          const code = await nextSequentialCode('DE-CUS-', 'customers');
          const createdCust = await insertDoc('customers', {
            customer_code: code,
            name: String(lead['customer_name']),
            organization_name: String(lead['organization_name'] ?? ''),
            customer_type: customerType,
            phone: String(lead['phone']),
            email: String(lead['email'] ?? ''),
            gstin: '',
            billing_address: String(lead['location'] ?? ''),
            shipping_address: String(lead['location'] ?? ''),
            city: String(lead['location'] ?? ''),
            state: 'Maharashtra',
            pin_code: '',
            notes: `Converted from Lead ${String(lead['lead_code'])}. Interested in: ${String(lead['interested_products'] ?? '')}`,
            source_lead_id: id,
            is_archived: 0,
            created_at: now,
            updated_at: now,
          });
          customerId = Number(createdCust['id']);
        }

        await updateOneDoc('leads', { id }, { status: 'Converted', converted_customer_id: customerId, updated_at: now });
        await insertDoc('lead_activities', {
          lead_id: id,
          user_id: req.authUser!.id,
          action: 'Converted to Customer',
          details: `Linked to Customer #${customerId}`,
          created_at: now,
        });
        await logAudit(req.authUser!.id, req.authUser!.email, 'CONVERT_LEAD', 'leads', id, `Customer ID ${customerId}`);
        const customer = await findOneDoc('customers', { id: customerId });
        return { customer, alreadyConverted: false };
      });
      res.json(result);
    } catch (err) {
      if (err instanceof Error && err.message === 'LEAD_NOT_FOUND') {
        res.status(404).json({ error: 'Lead not found' });
        return;
      }
      throw err;
    }
  }),
);

// --- CUSTOMERS ---
const customerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  organization_name: z.string().trim().max(160).optional().default(''),
  customer_type: z
    .enum(['Hospital', 'Clinic', 'Doctor', 'Medical Store', 'Healthcare Institution', 'Distributor', 'Other'])
    .optional()
    .default('Hospital'),
  phone: z.string().trim().min(7).max(25),
  email: z.string().trim().email().or(z.literal('')).optional().default(''),
  gstin: z.string().trim().max(20).optional().default(''),
  billing_address: z.string().trim().max(400).optional().default(''),
  shipping_address: z.string().trim().max(400).optional().default(''),
  city: z.string().trim().max(80).optional().default(''),
  state: z.string().trim().max(80).optional().default('Maharashtra'),
  pin_code: z.string().trim().max(12).optional().default(''),
  notes: z.string().trim().max(2000).optional().default(''),
});

router.get(
  '/customers',
  requirePermission('customers.manage'),
  asyncHandler(async (req, res) => {
    const search = String(req.query['search'] ?? '').trim();
    const type = String(req.query['type'] ?? '').trim();
    const archived = req.query['archived'] === '1' ? 1 : 0;

    const filter: Record<string, unknown> = { is_archived: archived };
    if (type) filter['customer_type'] = type;
    if (search) {
      const rx = escapeRegex(search);
      filter['$or'] = [
        { customer_code: rx },
        { name: rx },
        { organization_name: rx },
        { phone: rx },
        { city: rx },
      ];
    }

    const [rows, invoices, orders] = await Promise.all([
      findDocs('customers', filter, { sort: { id: -1 } }),
      findDocs('invoices'),
      findDocs('sales_orders'),
    ]);

    const outstandingByCustomer = new Map<number, number>();
    for (const inv of invoices) {
      if (['Cancelled', 'Paid'].includes(String(inv['status']))) continue;
      const cid = Number(inv['customer_id']);
      outstandingByCustomer.set(cid, (outstandingByCustomer.get(cid) ?? 0) + Number(inv['outstanding_amount'] ?? 0));
    }

    const orderCountByCustomer = new Map<number, number>();
    for (const o of orders) {
      const cid = Number(o['customer_id']);
      orderCountByCustomer.set(cid, (orderCountByCustomer.get(cid) ?? 0) + 1);
    }

    const enriched = rows.map((c) => {
      const cid = Number(c['id']);
      return {
        ...c,
        outstanding_balance: outstandingByCustomer.get(cid) ?? 0,
        order_count: orderCountByCustomer.get(cid) ?? 0,
      };
    });

    res.json({ customers: enriched });
  }),
);

router.post(
  '/customers',
  requirePermission('customers.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = customerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid customer details' });
      return;
    }
    const d = parsed.data;
    const duplicate = await findOneDoc('customers', { phone: d.phone, is_archived: 0 });
    if (duplicate) {
      res.status(409).json({
        error: `Customer with phone ${d.phone} already exists (${String(duplicate['customer_code'])} · ${String(duplicate['name'])})`,
      });
      return;
    }

    const code = await nextSequentialCode('DE-CUS-', 'customers');
    const now = nowIso();
    const customer = await insertDoc('customers', {
      customer_code: code,
      name: d.name,
      organization_name: d.organization_name,
      customer_type: d.customer_type,
      phone: d.phone,
      email: d.email,
      gstin: d.gstin.toUpperCase(),
      billing_address: d.billing_address,
      shipping_address: d.shipping_address || d.billing_address,
      city: d.city,
      state: d.state,
      pin_code: d.pin_code,
      notes: d.notes,
      source_lead_id: null,
      is_archived: 0,
      created_at: now,
      updated_at: now,
    });
    const id = Number(customer['id']);
    await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_CUSTOMER', 'customers', id, `${code} · ${d.name}`);
    res.status(201).json({ customer });
  }),
);

router.get(
  '/customers/:id',
  requirePermission('customers.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    const customer = await findOneDoc('customers', { id });
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const sourceLeadId = customer['source_lead_id'] ? Number(customer['source_lead_id']) : null;
    const [orders, quotations, invoices, payments, allLeads, rawComms, followups, users] = await Promise.all([
      findDocs('sales_orders', { customer_id: id }, { sort: { id: -1 } }),
      findDocs('quotations', { customer_id: id }, { sort: { id: -1 } }),
      findDocs('invoices', { customer_id: id }, { sort: { id: -1 } }),
      findDocs('payments', { customer_id: id }, { sort: { id: -1 } }),
      findDocs('leads', {}, { sort: { id: -1 } }),
      findDocs('communications', { customer_id: id }, { sort: { communicated_at: -1 } }),
      findDocs('lead_followups', { customer_id: id }, { sort: { scheduled_at: -1 } }),
      findDocs('users'),
    ]);

    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));
    const enquiries = allLeads.filter(
      (l) => Number(l['converted_customer_id']) === id || (sourceLeadId !== null && Number(l['id']) === sourceLeadId),
    );
    const communications = rawComms.map((c) => ({
      ...c,
      user_name: c['user_id'] ? userMap.get(Number(c['user_id'])) ?? null : null,
    }));
    const outstandingBalance = invoices
      .filter((i) => !['Cancelled', 'Paid'].includes(String(i['status'])))
      .reduce((s, i) => s + Number(i['outstanding_amount'] ?? 0), 0);

    res.json({
      customer,
      outstandingBalance,
      orders,
      quotations,
      invoices,
      payments,
      enquiries,
      communications,
      followups,
    });
  }),
);

router.patch(
  '/customers/:id',
  requirePermission('customers.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const existing = await findOneDoc('customers', { id });
    if (!existing) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const parsed = customerSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid customer update' });
      return;
    }
    const d = parsed.data;
    await updateOneDoc(
      'customers',
      { id },
      {
        name: d.name ?? existing['name'],
        organization_name: d.organization_name ?? existing['organization_name'],
        customer_type: d.customer_type ?? existing['customer_type'],
        phone: d.phone ?? existing['phone'],
        email: d.email ?? existing['email'],
        gstin: (d.gstin ?? String(existing['gstin'] ?? '')).toUpperCase(),
        billing_address: d.billing_address ?? existing['billing_address'],
        shipping_address: d.shipping_address ?? existing['shipping_address'],
        city: d.city ?? existing['city'],
        state: d.state ?? existing['state'],
        pin_code: d.pin_code ?? existing['pin_code'],
        notes: d.notes ?? existing['notes'],
        updated_at: nowIso(),
      },
    );
    await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_CUSTOMER', 'customers', id, String(d.name ?? existing['name']));
    res.json({ customer: await findOneDoc('customers', { id }) });
  }),
);

router.post(
  '/customers/:id/archive',
  requirePermission('customers.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const archive = req.body?.archived === false ? 0 : 1;
    await updateOneDoc('customers', { id }, { is_archived: archive, updated_at: nowIso() });
    await logAudit(req.authUser!.id, req.authUser!.email, archive ? 'ARCHIVE_CUSTOMER' : 'RESTORE_CUSTOMER', 'customers', id);
    res.json({ success: true });
  }),
);

router.post(
  '/customers/import',
  requirePermission('customers.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) {
      res.status(400).json({ error: 'No customer rows supplied' });
      return;
    }
    let imported = 0;
    let skipped = 0;
    await withStoreTransaction(async () => {
      const now = nowIso();
      for (const raw of rows) {
        const parsed = customerSchema.safeParse(raw);
        if (!parsed.success) {
          skipped++;
          continue;
        }
        const d = parsed.data;
        const dup = await findOneDoc('customers', { phone: d.phone });
        if (dup) {
          skipped++;
          continue;
        }
        const code = await nextSequentialCode('DE-CUS-', 'customers');
        await insertDoc('customers', {
          customer_code: code,
          name: d.name,
          organization_name: d.organization_name,
          customer_type: d.customer_type,
          phone: d.phone,
          email: d.email,
          gstin: d.gstin.toUpperCase(),
          billing_address: d.billing_address,
          shipping_address: d.shipping_address || d.billing_address,
          city: d.city,
          state: d.state,
          pin_code: d.pin_code,
          notes: d.notes,
          source_lead_id: null,
          is_archived: 0,
          created_at: now,
          updated_at: now,
        });
        imported++;
      }
    });
    await logAudit(req.authUser!.id, req.authUser!.email, 'IMPORT_CUSTOMERS', 'customers', '', `Imported ${imported}, skipped ${skipped}`);
    res.json({ imported, skipped });
  }),
);

// --- TASKS, FOLLOW-UPS, COMMUNICATIONS, NOTIFICATIONS ---
router.get(
  '/tasks',
  requirePermission('followups.manage'),
  asyncHandler(async (_req, res) => {
    const [rawTasks, users, leads, customers, orders] = await Promise.all([
      findDocs('tasks'),
      findDocs('users'),
      findDocs('leads'),
      findDocs('customers'),
      findDocs('sales_orders'),
    ]);
    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));
    const leadMap = new Map(leads.map((l) => [Number(l['id']), l]));
    const custMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const orderMap = new Map(orders.map((o) => [Number(o['id']), o]));

    const rank = (s: string) => (s === 'Overdue' ? 1 : s === 'Pending' ? 2 : s === 'In Progress' ? 3 : 4);
    const tasks = rawTasks
      .map((t): Record<string, unknown> => {
        const lead = t['lead_id'] ? leadMap.get(Number(t['lead_id'])) : undefined;
        const cust = t['customer_id'] ? custMap.get(Number(t['customer_id'])) : undefined;
        const ord = t['order_id'] ? orderMap.get(Number(t['order_id'])) : undefined;
        return {
          ...t,
          assigned_user_name: t['assigned_user_id'] ? userMap.get(Number(t['assigned_user_id'])) ?? null : null,
          lead_code: lead?.['lead_code'] ?? null,
          lead_name: lead?.['customer_name'] ?? null,
          customer_code: cust?.['customer_code'] ?? null,
          customer_name: cust?.['name'] ?? null,
          order_number: ord?.['order_number'] ?? null,
        };
      })
      .sort((a, b) => {
        const r = rank(String(a['status'] ?? '')) - rank(String(b['status'] ?? ''));
        if (r !== 0) return r;
        return String(a['due_date'] ?? '').localeCompare(String(b['due_date'] ?? ''));
      });

    res.json({ tasks });
  }),
);

router.post(
  '/tasks',
  requirePermission('followups.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const title = String(req.body?.title ?? '').trim();
    if (!title) {
      res.status(400).json({ error: 'Task title is required' });
      return;
    }
    const now = nowIso();
    const task = await insertDoc('tasks', {
      title,
      description: String(req.body?.description ?? ''),
      priority: String(req.body?.priority ?? 'Medium'),
      status: String(req.body?.status ?? 'Pending'),
      due_date: String(req.body?.due_date ?? ''),
      reminder_at: String(req.body?.reminder_at ?? ''),
      assigned_user_id: req.body?.assigned_user_id ? Number(req.body.assigned_user_id) : req.authUser!.id,
      lead_id: req.body?.lead_id ? Number(req.body.lead_id) : null,
      customer_id: req.body?.customer_id ? Number(req.body.customer_id) : null,
      order_id: req.body?.order_id ? Number(req.body.order_id) : null,
      notes: String(req.body?.notes ?? ''),
      created_by: req.authUser!.id,
      created_at: now,
      updated_at: now,
    });
    res.status(201).json({ task });
  }),
);

router.patch(
  '/tasks/:id',
  requirePermission('followups.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    const existing = await findOneDoc('tasks', { id });
    if (!existing) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    await updateOneDoc(
      'tasks',
      { id },
      {
        title: req.body?.title !== undefined ? String(req.body.title) : existing['title'],
        status: req.body?.status !== undefined ? String(req.body.status) : existing['status'],
        priority: req.body?.priority !== undefined ? String(req.body.priority) : existing['priority'],
        due_date: req.body?.due_date !== undefined ? String(req.body.due_date) : existing['due_date'],
        notes: req.body?.notes !== undefined ? String(req.body.notes) : existing['notes'],
        updated_at: nowIso(),
      },
    );
    res.json({ task: await findOneDoc('tasks', { id }) });
  }),
);

router.get(
  '/followups',
  requirePermission('followups.manage'),
  asyncHandler(async (_req, res) => {
    const [rawFollowups, leads, customers, users] = await Promise.all([
      findDocs('lead_followups'),
      findDocs('leads'),
      findDocs('customers'),
      findDocs('users'),
    ]);
    const leadMap = new Map(leads.map((l) => [Number(l['id']), l]));
    const custMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));

    const followups = rawFollowups
      .map((lf): Record<string, unknown> => {
        const lead = lf['lead_id'] ? leadMap.get(Number(lf['lead_id'])) : undefined;
        const cust = lf['customer_id'] ? custMap.get(Number(lf['customer_id'])) : undefined;
        return {
          ...lf,
          lead_code: lead?.['lead_code'] ?? null,
          lead_name: lead?.['customer_name'] ?? null,
          lead_phone: lead?.['phone'] ?? null,
          customer_code: cust?.['customer_code'] ?? null,
          customer_name: cust?.['name'] ?? null,
          customer_phone: cust?.['phone'] ?? null,
          user_name: lf['user_id'] ? userMap.get(Number(lf['user_id'])) ?? null : null,
        };
      })
      .sort((a, b) => {
        const r = (String(a['status']) === 'Pending' ? 1 : 2) - (String(b['status']) === 'Pending' ? 1 : 2);
        if (r !== 0) return r;
        return String(a['scheduled_at'] ?? '').localeCompare(String(b['scheduled_at'] ?? ''));
      });

    res.json({ followups });
  }),
);

router.post(
  '/followups',
  requirePermission('followups.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const scheduledAt = String(req.body?.scheduled_at ?? '').trim();
    if (!scheduledAt) {
      res.status(400).json({ error: 'Follow-up date/time is required' });
      return;
    }
    const leadId = req.body?.lead_id ? Number(req.body.lead_id) : null;
    const customerId = req.body?.customer_id ? Number(req.body.customer_id) : null;
    const created = await insertDoc('lead_followups', {
      lead_id: leadId,
      customer_id: customerId,
      user_id: req.authUser!.id,
      scheduled_at: scheduledAt,
      status: 'Pending',
      notes: String(req.body?.notes ?? ''),
      completed_at: null,
      created_at: nowIso(),
    });
    if (leadId) {
      await updateOneDoc('leads', { id: leadId }, { follow_up_date: scheduledAt, updated_at: nowIso() });
    }
    res.status(201).json({ id: Number(created['id']) });
  }),
);

router.patch(
  '/followups/:id',
  requirePermission('followups.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    const status = String(req.body?.status ?? 'Completed');
    await updateOneDoc(
      'lead_followups',
      { id },
      { status, completed_at: status === 'Completed' ? nowIso() : null },
    );
    res.json({ success: true });
  }),
);

router.get(
  '/communications',
  requirePermission('followups.manage'),
  asyncHandler(async (_req, res) => {
    const [rawComms, customers, leads, users] = await Promise.all([
      findDocs('communications', {}, { sort: { communicated_at: -1, id: -1 } }),
      findDocs('customers'),
      findDocs('leads'),
      findDocs('users'),
    ]);
    const custMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const leadMap = new Map(leads.map((l) => [Number(l['id']), l]));
    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));

    const communications = rawComms.map((cm) => {
      const cust = cm['customer_id'] ? custMap.get(Number(cm['customer_id'])) : undefined;
      const lead = cm['lead_id'] ? leadMap.get(Number(cm['lead_id'])) : undefined;
      return {
        ...cm,
        customer_code: cust?.['customer_code'] ?? null,
        customer_name: cust?.['name'] ?? null,
        customer_phone: cust?.['phone'] ?? null,
        lead_code: lead?.['lead_code'] ?? null,
        lead_name: lead?.['customer_name'] ?? null,
        lead_phone: lead?.['phone'] ?? null,
        user_name: cm['user_id'] ? userMap.get(Number(cm['user_id'])) ?? null : null,
      };
    });

    res.json({ communications });
  }),
);

router.post(
  '/communications',
  requirePermission('followups.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const channel = String(req.body?.channel ?? 'Phone Call');
    const summary = String(req.body?.summary ?? '').trim();
    if (!summary) {
      res.status(400).json({ error: 'Communication summary is required' });
      return;
    }
    const now = nowIso();
    const created = await insertDoc('communications', {
      customer_id: req.body?.customer_id ? Number(req.body.customer_id) : null,
      lead_id: req.body?.lead_id ? Number(req.body.lead_id) : null,
      channel,
      direction: String(req.body?.direction ?? 'Outbound'),
      subject: String(req.body?.subject ?? ''),
      summary,
      user_id: req.authUser!.id,
      communicated_at: now,
      created_at: now,
    });
    res.status(201).json({ id: Number(created['id']) });
  }),
);

router.get(
  '/notifications',
  asyncHandler(async (_req, res) => {
    const [notifications, unread] = await Promise.all([
      findDocs('notifications', {}, { sort: { id: -1 }, limit: 100 }),
      findDocs('notifications', { is_read: 0 }),
    ]);
    res.json({ notifications, unreadCount: unread.length });
  }),
);

router.post(
  '/notifications/:id/read',
  asyncHandler(async (req, res) => {
    await updateOneDoc('notifications', { id: Number(req.params['id']) }, { is_read: 1 });
    res.json({ success: true });
  }),
);

router.post(
  '/notifications/read-all',
  asyncHandler(async (_req, res) => {
    await updateManyDocs('notifications', { is_read: 0 }, { is_read: 1 });
    res.json({ success: true });
  }),
);

export default router;
