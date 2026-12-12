import { Router } from 'express';
import { z } from 'zod';
import { createNotification, db, logAudit, nextSequentialCode, withTransaction } from '../db.ts';
import { type AuthRequest, requireAuth, requirePermission } from '../auth.ts';

const router = Router();
router.use(requireAuth);

// --- DASHBOARD ANALYTICS (100% REAL DATABASE RECORDS) ---
router.get('/dashboard', requirePermission('dashboard.view'), (req, res) => {
  try {
    const range = String(req.query['range'] ?? '30d');
    const daysMap: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '365d': 365, all: 3650 };
    const days = daysMap[range] ?? 30;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);

    const revTotal = (
      db.prepare(`SELECT COALESCE(SUM(grand_total), 0) as total FROM invoices WHERE status != 'Cancelled'`).get() as {
        total: number;
      }
    ).total;

    const revMonthly = (
      db
        .prepare(
          `SELECT COALESCE(SUM(grand_total), 0) as total FROM invoices WHERE status != 'Cancelled' AND issue_date >= ?`,
        )
        .get(monthStart) as { total: number }
    ).total;

    const totalSalesCount = (
      db.prepare(`SELECT COUNT(*) as cnt FROM sales_orders WHERE status != 'Cancelled'`).get() as { cnt: number }
    ).cnt;

    const totalCustomers = (
      db.prepare(`SELECT COUNT(*) as cnt FROM customers WHERE is_archived = 0`).get() as { cnt: number }
    ).cnt;

    const newCustomers = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM customers WHERE is_archived = 0 AND date(created_at) >= ?`)
        .get(monthStart) as { cnt: number }
    ).cnt;

    const totalLeads = (db.prepare(`SELECT COUNT(*) as cnt FROM leads`).get() as { cnt: number }).cnt;
    const pendingLeads = (
      db.prepare(`SELECT COUNT(*) as cnt FROM leads WHERE status NOT IN ('Converted', 'Lost')`).get() as { cnt: number }
    ).cnt;
    const convertedLeads = (
      db.prepare(`SELECT COUNT(*) as cnt FROM leads WHERE status = 'Converted'`).get() as { cnt: number }
    ).cnt;

    const pendingQuotations = (
      db.prepare(`SELECT COUNT(*) as cnt FROM quotations WHERE status IN ('Draft', 'Sent', 'Viewed')`).get() as {
        cnt: number;
      }
    ).cnt;
    const approvedQuotations = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM quotations WHERE status IN ('Accepted', 'Converted to Order')`)
        .get() as { cnt: number }
    ).cnt;

    const totalOrders = (db.prepare(`SELECT COUNT(*) as cnt FROM sales_orders`).get() as { cnt: number }).cnt;
    const pendingOrders = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM sales_orders WHERE status IN ('Pending', 'Confirmed', 'Processing', 'Ready for Dispatch')`,
        )
        .get() as { cnt: number }
    ).cnt;
    const completedOrders = (
      db.prepare(`SELECT COUNT(*) as cnt FROM sales_orders WHERE status = 'Delivered'`).get() as { cnt: number }
    ).cnt;

    const outstandingPayments = (
      db
        .prepare(
          `SELECT COALESCE(SUM(outstanding_amount), 0) as total FROM invoices WHERE status NOT IN ('Cancelled', 'Paid')`,
        )
        .get() as { total: number }
    ).total;

    const lowStockProducts = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt FROM products WHERE visibility != 'Archived' AND current_stock > 0 AND current_stock <= min_stock_level`,
        )
        .get() as { cnt: number }
    ).cnt;

    const outOfStockProducts = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM products WHERE visibility != 'Archived' AND current_stock <= 0`)
        .get() as { cnt: number }
    ).cnt;

    // Charts
    const revenueTrend = db
      .prepare(
        `SELECT substr(issue_date, 1, 7) as period,
                COALESCE(SUM(grand_total), 0) as revenue,
                COALESCE(SUM(amount_paid), 0) as collected,
                COUNT(*) as invoice_count
         FROM invoices
         WHERE status != 'Cancelled' AND issue_date >= ?
         GROUP BY period
         ORDER BY period ASC`,
      )
      .all(cutoff);

    const salesPerformance = db
      .prepare(
        `SELECT order_date as date,
                COUNT(*) as orders,
                COALESCE(SUM(total_amount), 0) as total
         FROM sales_orders
         WHERE status != 'Cancelled' AND order_date >= ?
         GROUP BY order_date
         ORDER BY order_date ASC`,
      )
      .all(cutoff);

    const leadPipeline = db
      .prepare(`SELECT status, COUNT(*) as count FROM leads GROUP BY status`)
      .all();

    const bestSellingProducts = db
      .prepare(
        `SELECT soi.product_name as name,
                SUM(soi.quantity) as quantity_sold,
                COALESCE(SUM(soi.line_total), 0) as revenue
         FROM sales_order_items soi
         INNER JOIN sales_orders so ON soi.order_id = so.id
         WHERE so.status != 'Cancelled' AND so.order_date >= ?
         GROUP BY soi.product_name
         ORDER BY revenue DESC
         LIMIT 6`,
      )
      .all(cutoff);

    const categoryPerformance = db
      .prepare(
        `SELECT COALESCE(pc.name, 'Uncategorized') as category,
                COUNT(DISTINCT p.id) as product_count,
                COALESCE(SUM(soi.line_total), 0) as revenue
         FROM product_categories pc
         LEFT JOIN products p ON p.category_id = pc.id
         LEFT JOIN sales_order_items soi ON soi.product_id = p.id
         GROUP BY pc.id, pc.name
         ORDER BY revenue DESC, product_count DESC`,
      )
      .all();

    const paymentStatusOverview = db
      .prepare(
        `SELECT status, COUNT(*) as count, COALESCE(SUM(grand_total), 0) as total
         FROM invoices
         WHERE status != 'Cancelled'
         GROUP BY status`,
      )
      .all();

    const recentOrders = db
      .prepare(
        `SELECT so.id, so.order_number, so.status, so.payment_status, so.total_amount, so.order_date,
                c.name as customer_name, c.organization_name
         FROM sales_orders so
         LEFT JOIN customers c ON so.customer_id = c.id
         ORDER BY so.id DESC LIMIT 6`,
      )
      .all();

    const recentEnquiries = db
      .prepare(
        `SELECT id, lead_code, customer_name, organization_name, phone, interested_products, status, source, created_at
         FROM leads ORDER BY id DESC LIMIT 6`,
      )
      .all();

    const lowStockList = db
      .prepare(
        `SELECT id, product_code, name, sku, current_stock, min_stock_level, unit
         FROM products
         WHERE visibility != 'Archived' AND current_stock <= min_stock_level
         ORDER BY current_stock ASC LIMIT 8`,
      )
      .all();

    const recentActivities = db
      .prepare(
        `SELECT id, user_email, action, entity_type, entity_id, details, created_at
         FROM audit_logs ORDER BY id DESC LIMIT 10`,
      )
      .all();

    const upcomingFollowups = db
      .prepare(
        `SELECT lf.id, lf.scheduled_at, lf.status, lf.notes,
                l.lead_code, l.customer_name as lead_name,
                c.customer_code, c.name as customer_name
         FROM lead_followups lf
         LEFT JOIN leads l ON lf.lead_id = l.id
         LEFT JOIN customers c ON lf.customer_id = c.id
         WHERE lf.status != 'Completed'
         ORDER BY lf.scheduled_at ASC LIMIT 8`,
      )
      .all();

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
  } catch (err) {
    console.error('Dashboard stats failed:', err);
    res.status(500).json({ error: 'Unable to load dashboard analytics' });
  }
});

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

router.get('/leads', requirePermission('leads.manage'), (req, res) => {
  const search = String(req.query['search'] ?? '').trim();
  const status = String(req.query['status'] ?? '').trim();
  const source = String(req.query['source'] ?? '').trim();
  const priority = String(req.query['priority'] ?? '').trim();
  const page = Math.max(1, Number(req.query['page'] ?? 1));
  const limit = Math.min(100, Math.max(1, Number(req.query['limit'] ?? 25)));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const params: unknown[] = [];

  if (search) {
    where.push(
      `(l.lead_code LIKE ? OR l.customer_name LIKE ? OR l.organization_name LIKE ? OR l.phone LIKE ? OR l.interested_products LIKE ?)`,
    );
    const pattern = `%${search}%`;
    params.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (status) {
    where.push(`l.status = ?`);
    params.push(status);
  }
  if (source) {
    where.push(`l.source = ?`);
    params.push(source);
  }
  if (priority) {
    where.push(`l.priority = ?`);
    params.push(priority);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = db.prepare(`SELECT COUNT(*) as cnt FROM leads l ${whereSql}`).get(...params) as { cnt: number };

  const rows = db
    .prepare(
      `SELECT l.*, u.full_name as assigned_user_name
       FROM leads l
       LEFT JOIN users u ON l.assigned_user_id = u.id
       ${whereSql}
       ORDER BY l.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset);

  res.json({ leads: rows, total: totalRow.cnt, page, limit });
});

router.post('/leads', requirePermission('leads.manage'), (req: AuthRequest, res) => {
  const parsed = leadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid lead payload' });
    return;
  }
  const d = parsed.data;
  const created = withTransaction(() => {
    const leadCode = nextSequentialCode('DE-LD-', 'leads', 'lead_code');
    const info = db
      .prepare(
        `INSERT INTO leads (
          lead_code, customer_name, organization_name, phone, email, location,
          interested_products, quantity_required, message, source, status, priority,
          assigned_user_id, follow_up_date, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        leadCode,
        d.customer_name,
        d.organization_name,
        d.phone,
        d.email,
        d.location,
        d.interested_products,
        d.quantity_required,
        d.message,
        d.source,
        d.status,
        d.priority,
        d.assigned_user_id ?? req.authUser!.id,
        d.follow_up_date ?? null,
        d.notes,
      );
    const id = Number(info.lastInsertRowid);
    db.prepare(`INSERT INTO lead_activities (lead_id, user_id, action, details) VALUES (?, ?, ?, ?)`).run(
      id,
      req.authUser!.id,
      'Lead Created',
      `Added via ${d.source} by ${req.authUser!.full_name}`,
    );
    logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_LEAD', 'leads', id, leadCode);
    return db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id);
  });
  res.status(201).json({ lead: created });
});

router.get('/leads/:id', requirePermission('leads.manage'), (req, res) => {
  const id = Number(req.params['id']);
  const lead = db
    .prepare(
      `SELECT l.*, u.full_name as assigned_user_name
       FROM leads l LEFT JOIN users u ON l.assigned_user_id = u.id
       WHERE l.id = ?`,
    )
    .get(id);
  if (!lead) {
    res.status(404).json({ error: 'Lead not found' });
    return;
  }
  const activities = db
    .prepare(
      `SELECT la.*, u.full_name as user_name FROM lead_activities la
       LEFT JOIN users u ON la.user_id = u.id WHERE la.lead_id = ? ORDER BY la.id DESC`,
    )
    .all(id);
  const followups = db
    .prepare(`SELECT * FROM lead_followups WHERE lead_id = ? ORDER BY scheduled_at DESC`)
    .all(id);
  const communications = db
    .prepare(`SELECT * FROM communications WHERE lead_id = ? ORDER BY communicated_at DESC`)
    .all(id);
  res.json({ lead, activities, followups, communications });
});

router.patch('/leads/:id', requirePermission('leads.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const existing = db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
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
  const updated = withTransaction(() => {
    const merged = {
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
    };

    db.prepare(
      `UPDATE leads SET
        customer_name = ?, organization_name = ?, phone = ?, email = ?, location = ?,
        interested_products = ?, quantity_required = ?, message = ?, source = ?, status = ?,
        priority = ?, assigned_user_id = ?, follow_up_date = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      merged.customer_name,
      merged.organization_name,
      merged.phone,
      merged.email,
      merged.location,
      merged.interested_products,
      merged.quantity_required,
      merged.message,
      merged.source,
      merged.status,
      merged.priority,
      merged.assigned_user_id,
      merged.follow_up_date,
      merged.notes,
      id,
    );

    if (d.status && d.status !== existing['status']) {
      db.prepare(`INSERT INTO lead_activities (lead_id, user_id, action, details) VALUES (?, ?, ?, ?)`).run(
        id,
        req.authUser!.id,
        'Status Changed',
        `${String(existing['status'])} → ${d.status}`,
      );
    }
    logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_LEAD', 'leads', id, `Status: ${String(merged.status)}`);
    return db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id);
  });
  res.json({ lead: updated });
});

router.post('/leads/:id/activities', requirePermission('leads.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const action = String(req.body?.action ?? 'Note Added').trim();
  const details = String(req.body?.details ?? '').trim();
  if (!details) {
    res.status(400).json({ error: 'Activity note is required' });
    return;
  }
  db.prepare(`INSERT INTO lead_activities (lead_id, user_id, action, details) VALUES (?, ?, ?, ?)`).run(
    id,
    req.authUser!.id,
    action,
    details,
  );
  res.status(201).json({ success: true });
});

router.post('/leads/:id/convert', requirePermission('leads.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const customerType = String(req.body?.customer_type ?? 'Hospital');

  try {
    const result = withTransaction(() => {
      const lead = db.prepare(`SELECT * FROM leads WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
      if (!lead) throw new Error('LEAD_NOT_FOUND');

      if (lead['converted_customer_id']) {
        const existingCustomer = db
          .prepare(`SELECT * FROM customers WHERE id = ?`)
          .get(Number(lead['converted_customer_id']));
        return { customer: existingCustomer, alreadyConverted: true };
      }

      // Duplicate check by normalized phone or email
      const phoneDigits = String(lead['phone'] ?? '').replace(/\D/g, '').slice(-10);
      const email = String(lead['email'] ?? '').trim().toLowerCase();
      let existingMatch = phoneDigits
        ? (db
            .prepare(`SELECT * FROM customers WHERE replace(replace(phone, ' ', ''), '+', '') LIKE ? AND is_archived = 0`)
            .get(`%${phoneDigits}`) as Record<string, unknown> | undefined)
        : undefined;
      if (!existingMatch && email) {
        existingMatch = db
          .prepare(`SELECT * FROM customers WHERE lower(email) = ? AND is_archived = 0`)
          .get(email) as Record<string, unknown> | undefined;
      }

      let customerId: number;
      if (existingMatch && !req.body?.force_new) {
        customerId = Number(existingMatch['id']);
      } else {
        const code = nextSequentialCode('DE-CUS-', 'customers', 'customer_code');
        const insertCust = db
          .prepare(
            `INSERT INTO customers (
              customer_code, name, organization_name, customer_type, phone, email,
              billing_address, shipping_address, city, state, notes, source_lead_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Maharashtra', ?, ?)`,
          )
          .run(
            code,
            String(lead['customer_name']),
            String(lead['organization_name'] ?? ''),
            customerType,
            String(lead['phone']),
            String(lead['email'] ?? ''),
            String(lead['location'] ?? ''),
            String(lead['location'] ?? ''),
            String(lead['location'] ?? ''),
            `Converted from Lead ${String(lead['lead_code'])}. Interested in: ${String(lead['interested_products'] ?? '')}`,
            id,
          );
        customerId = Number(insertCust.lastInsertRowid);
      }

      db.prepare(
        `UPDATE leads SET status = 'Converted', converted_customer_id = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(customerId, id);

      db.prepare(`INSERT INTO lead_activities (lead_id, user_id, action, details) VALUES (?, ?, ?, ?)`).run(
        id,
        req.authUser!.id,
        'Converted to Customer',
        `Linked to Customer #${customerId}`,
      );

      logAudit(req.authUser!.id, req.authUser!.email, 'CONVERT_LEAD', 'leads', id, `Customer ID ${customerId}`);
      const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(customerId);
      return { customer, alreadyConverted: false };
    });
    res.json(result);
  } catch (err) {
    if (err instanceof Error && err.message === 'LEAD_NOT_FOUND') {
      res.status(404).json({ error: 'Lead not found' });
      return;
    }
    console.error('Lead conversion failed:', err);
    res.status(500).json({ error: 'Unable to convert lead' });
  }
});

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

router.get('/customers', requirePermission('customers.manage'), (req, res) => {
  const search = String(req.query['search'] ?? '').trim();
  const type = String(req.query['type'] ?? '').trim();
  const archived = req.query['archived'] === '1' ? 1 : 0;

  const where: string[] = [`c.is_archived = ?`];
  const params: unknown[] = [archived];

  if (search) {
    where.push(
      `(c.customer_code LIKE ? OR c.name LIKE ? OR c.organization_name LIKE ? OR c.phone LIKE ? OR c.city LIKE ?)`,
    );
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat, pat);
  }
  if (type) {
    where.push(`c.customer_type = ?`);
    params.push(type);
  }

  const rows = db
    .prepare(
      `SELECT c.*,
              COALESCE((SELECT SUM(i.outstanding_amount) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('Cancelled', 'Paid')), 0) as outstanding_balance,
              (SELECT COUNT(*) FROM sales_orders so WHERE so.customer_id = c.id) as order_count
       FROM customers c
       WHERE ${where.join(' AND ')}
       ORDER BY c.id DESC`,
    )
    .all(...params);

  res.json({ customers: rows });
});

router.post('/customers', requirePermission('customers.manage'), (req: AuthRequest, res) => {
  const parsed = customerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid customer details' });
    return;
  }
  const d = parsed.data;
  const duplicate = db
    .prepare(`SELECT id, customer_code, name FROM customers WHERE phone = ? AND is_archived = 0`)
    .get(d.phone) as { id: number; customer_code: string; name: string } | undefined;
  if (duplicate) {
    res.status(409).json({
      error: `Customer with phone ${d.phone} already exists (${duplicate.customer_code} · ${duplicate.name})`,
    });
    return;
  }

  const code = nextSequentialCode('DE-CUS-', 'customers', 'customer_code');
  const info = db
    .prepare(
      `INSERT INTO customers (
        customer_code, name, organization_name, customer_type, phone, email, gstin,
        billing_address, shipping_address, city, state, pin_code, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      code,
      d.name,
      d.organization_name,
      d.customer_type,
      d.phone,
      d.email,
      d.gstin.toUpperCase(),
      d.billing_address,
      d.shipping_address || d.billing_address,
      d.city,
      d.state,
      d.pin_code,
      d.notes,
    );
  const id = Number(info.lastInsertRowid);
  logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_CUSTOMER', 'customers', id, `${code} · ${d.name}`);
  const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id);
  res.status(201).json({ customer });
});

router.get('/customers/:id', requirePermission('customers.manage'), (req, res) => {
  const id = Number(req.params['id']);
  const customer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  const orders = db
    .prepare(`SELECT * FROM sales_orders WHERE customer_id = ? ORDER BY id DESC`)
    .all(id);
  const quotations = db
    .prepare(`SELECT * FROM quotations WHERE customer_id = ? ORDER BY id DESC`)
    .all(id);
  const invoices = db
    .prepare(`SELECT * FROM invoices WHERE customer_id = ? ORDER BY id DESC`)
    .all(id);
  const payments = db
    .prepare(`SELECT * FROM payments WHERE customer_id = ? ORDER BY id DESC`)
    .all(id);
  const enquiries = db
    .prepare(`SELECT * FROM leads WHERE converted_customer_id = ? OR id = (SELECT source_lead_id FROM customers WHERE id = ?) ORDER BY id DESC`)
    .all(id, id);
  const communications = db
    .prepare(`SELECT c.*, u.full_name as user_name FROM communications c LEFT JOIN users u ON c.user_id = u.id WHERE c.customer_id = ? ORDER BY c.communicated_at DESC`)
    .all(id);
  const followups = db
    .prepare(`SELECT * FROM lead_followups WHERE customer_id = ? ORDER BY scheduled_at DESC`)
    .all(id);
  const outstandingRow = db
    .prepare(
      `SELECT COALESCE(SUM(outstanding_amount), 0) as outstanding FROM invoices WHERE customer_id = ? AND status NOT IN ('Cancelled', 'Paid')`,
    )
    .get(id) as { outstanding: number };

  res.json({
    customer,
    outstandingBalance: outstandingRow.outstanding,
    orders,
    quotations,
    invoices,
    payments,
    enquiries,
    communications,
    followups,
  });
});

router.patch('/customers/:id', requirePermission('customers.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const existing = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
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
  db.prepare(
    `UPDATE customers SET
      name = ?, organization_name = ?, customer_type = ?, phone = ?, email = ?, gstin = ?,
      billing_address = ?, shipping_address = ?, city = ?, state = ?, pin_code = ?, notes = ?,
      updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    d.name ?? existing['name'],
    d.organization_name ?? existing['organization_name'],
    d.customer_type ?? existing['customer_type'],
    d.phone ?? existing['phone'],
    d.email ?? existing['email'],
    (d.gstin ?? String(existing['gstin'] ?? '')).toUpperCase(),
    d.billing_address ?? existing['billing_address'],
    d.shipping_address ?? existing['shipping_address'],
    d.city ?? existing['city'],
    d.state ?? existing['state'],
    d.pin_code ?? existing['pin_code'],
    d.notes ?? existing['notes'],
    id,
  );
  logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_CUSTOMER', 'customers', id, String(d.name ?? existing['name']));
  res.json({ customer: db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) });
});

router.post('/customers/:id/archive', requirePermission('customers.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const archive = req.body?.archived === false ? 0 : 1;
  db.prepare(`UPDATE customers SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`).run(archive, id);
  logAudit(req.authUser!.id, req.authUser!.email, archive ? 'ARCHIVE_CUSTOMER' : 'RESTORE_CUSTOMER', 'customers', id);
  res.json({ success: true });
});

router.post('/customers/import', requirePermission('customers.manage'), (req: AuthRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) {
    res.status(400).json({ error: 'No customer rows supplied' });
    return;
  }
  let imported = 0;
  let skipped = 0;
  withTransaction(() => {
    for (const raw of rows) {
      const parsed = customerSchema.safeParse(raw);
      if (!parsed.success) {
        skipped++;
        continue;
      }
      const d = parsed.data;
      const dup = db.prepare(`SELECT id FROM customers WHERE phone = ?`).get(d.phone);
      if (dup) {
        skipped++;
        continue;
      }
      const code = nextSequentialCode('DE-CUS-', 'customers', 'customer_code');
      db.prepare(
        `INSERT INTO customers (customer_code, name, organization_name, customer_type, phone, email, gstin, billing_address, shipping_address, city, state, pin_code, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        code,
        d.name,
        d.organization_name,
        d.customer_type,
        d.phone,
        d.email,
        d.gstin,
        d.billing_address,
        d.shipping_address || d.billing_address,
        d.city,
        d.state,
        d.pin_code,
        d.notes,
      );
      imported++;
    }
  });
  logAudit(req.authUser!.id, req.authUser!.email, 'IMPORT_CUSTOMERS', 'customers', '', `Imported ${imported}, skipped ${skipped}`);
  res.json({ imported, skipped });
});

// --- TASKS, FOLLOW-UPS, COMMUNICATIONS, NOTIFICATIONS ---
router.get('/tasks', requirePermission('followups.manage'), (_req, res) => {
  const tasks = db
    .prepare(
      `SELECT t.*, u.full_name as assigned_user_name,
              l.lead_code, l.customer_name as lead_name,
              c.customer_code, c.name as customer_name,
              so.order_number
       FROM tasks t
       LEFT JOIN users u ON t.assigned_user_id = u.id
       LEFT JOIN leads l ON t.lead_id = l.id
       LEFT JOIN customers c ON t.customer_id = c.id
       LEFT JOIN sales_orders so ON t.order_id = so.id
       ORDER BY CASE t.status WHEN 'Overdue' THEN 1 WHEN 'Pending' THEN 2 WHEN 'In Progress' THEN 3 ELSE 4 END, t.due_date ASC`,
    )
    .all();
  res.json({ tasks });
});

router.post('/tasks', requirePermission('followups.manage'), (req: AuthRequest, res) => {
  const title = String(req.body?.title ?? '').trim();
  if (!title) {
    res.status(400).json({ error: 'Task title is required' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO tasks (title, description, priority, status, due_date, reminder_at, assigned_user_id, lead_id, customer_id, order_id, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      title,
      String(req.body?.description ?? ''),
      String(req.body?.priority ?? 'Medium'),
      String(req.body?.status ?? 'Pending'),
      String(req.body?.due_date ?? ''),
      String(req.body?.reminder_at ?? ''),
      req.body?.assigned_user_id ? Number(req.body.assigned_user_id) : req.authUser!.id,
      req.body?.lead_id ? Number(req.body.lead_id) : null,
      req.body?.customer_id ? Number(req.body.customer_id) : null,
      req.body?.order_id ? Number(req.body.order_id) : null,
      String(req.body?.notes ?? ''),
      req.authUser!.id,
    );
  res.status(201).json({ task: db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(Number(info.lastInsertRowid)) });
});

router.patch('/tasks/:id', requirePermission('followups.manage'), (req, res) => {
  const id = Number(req.params['id']);
  const existing = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  db.prepare(
    `UPDATE tasks SET title = ?, status = ?, priority = ?, due_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(
    req.body?.title ?? existing['title'],
    req.body?.status ?? existing['status'],
    req.body?.priority ?? existing['priority'],
    req.body?.due_date ?? existing['due_date'],
    req.body?.notes ?? existing['notes'],
    id,
  );
  res.json({ task: db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) });
});

router.get('/followups', requirePermission('followups.manage'), (_req, res) => {
  const followups = db
    .prepare(
      `SELECT lf.*, l.lead_code, l.customer_name as lead_name, l.phone as lead_phone,
              c.customer_code, c.name as customer_name, c.phone as customer_phone,
              u.full_name as user_name
       FROM lead_followups lf
       LEFT JOIN leads l ON lf.lead_id = l.id
       LEFT JOIN customers c ON lf.customer_id = c.id
       LEFT JOIN users u ON lf.user_id = u.id
       ORDER BY CASE lf.status WHEN 'Pending' THEN 1 ELSE 2 END, lf.scheduled_at ASC`,
    )
    .all();
  res.json({ followups });
});

router.post('/followups', requirePermission('followups.manage'), (req: AuthRequest, res) => {
  const scheduledAt = String(req.body?.scheduled_at ?? '').trim();
  if (!scheduledAt) {
    res.status(400).json({ error: 'Follow-up date/time is required' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO lead_followups (lead_id, customer_id, user_id, scheduled_at, status, notes)
       VALUES (?, ?, ?, ?, 'Pending', ?)`,
    )
    .run(
      req.body?.lead_id ? Number(req.body.lead_id) : null,
      req.body?.customer_id ? Number(req.body.customer_id) : null,
      req.authUser!.id,
      scheduledAt,
      String(req.body?.notes ?? ''),
    );
  if (req.body?.lead_id) {
    db.prepare(`UPDATE leads SET follow_up_date = ?, updated_at = datetime('now') WHERE id = ?`).run(
      scheduledAt,
      Number(req.body.lead_id),
    );
  }
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.patch('/followups/:id', requirePermission('followups.manage'), (req, res) => {
  const id = Number(req.params['id']);
  const status = String(req.body?.status ?? 'Completed');
  db.prepare(
    `UPDATE lead_followups SET status = ?, completed_at = CASE WHEN ? = 'Completed' THEN datetime('now') ELSE NULL END WHERE id = ?`,
  ).run(status, status, id);
  res.json({ success: true });
});

router.get('/communications', requirePermission('followups.manage'), (_req, res) => {
  const communications = db
    .prepare(
      `SELECT cm.*, c.customer_code, c.name as customer_name, c.phone as customer_phone,
              l.lead_code, l.customer_name as lead_name, l.phone as lead_phone,
              u.full_name as user_name
       FROM communications cm
       LEFT JOIN customers c ON cm.customer_id = c.id
       LEFT JOIN leads l ON cm.lead_id = l.id
       LEFT JOIN users u ON cm.user_id = u.id
       ORDER BY cm.communicated_at DESC, cm.id DESC`,
    )
    .all();
  res.json({ communications });
});

router.post('/communications', requirePermission('followups.manage'), (req: AuthRequest, res) => {
  const channel = String(req.body?.channel ?? 'Phone Call');
  const summary = String(req.body?.summary ?? '').trim();
  if (!summary) {
    res.status(400).json({ error: 'Communication summary is required' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO communications (customer_id, lead_id, channel, direction, subject, summary, user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      req.body?.customer_id ? Number(req.body.customer_id) : null,
      req.body?.lead_id ? Number(req.body.lead_id) : null,
      channel,
      String(req.body?.direction ?? 'Outbound'),
      String(req.body?.subject ?? ''),
      summary,
      req.authUser!.id,
    );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.get('/notifications', (_req, res) => {
  const notifications = db.prepare(`SELECT * FROM notifications ORDER BY id DESC LIMIT 100`).all();
  const unreadRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE is_read = 0`)
    .get() as { cnt: number };
  res.json({ notifications, unreadCount: unreadRow.cnt });
});

router.post('/notifications/:id/read', (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ?`).run(Number(req.params['id']));
  res.json({ success: true });
});

router.post('/notifications/read-all', (_req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE is_read = 0`).run();
  res.json({ success: true });
});

export default router;
