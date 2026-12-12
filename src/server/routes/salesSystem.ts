import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { createNotification, db, logAudit, nextSequentialCode, withTransaction } from '../db.ts';
import { type AuthRequest, hashPassword, requireAuth, requirePermission } from '../auth.ts';
import { checkAndTriggerLowStockAlert } from './catalogInventory.ts';

const router = Router();
router.use(requireAuth);

function getSettingValue(key: string, fallback: string): string {
  const row = db.prepare(`SELECT value FROM business_settings WHERE key = ?`).get(key) as { value: string } | undefined;
  return row?.value || fallback;
}

// --- QUOTATIONS ---
const lineItemSchema = z.object({
  product_id: z.number().int().positive().nullable().optional(),
  product_name: z.string().trim().min(1),
  sku: z.string().trim().optional().default(''),
  hsn_code: z.string().trim().optional().default(''),
  quantity: z.number().int().min(1),
  unit_price: z.number().min(0),
  discount_percent: z.number().min(0).max(100).optional().default(0),
  gst_rate: z.number().min(0).max(28).optional().default(0),
});

const quotationSchema = z.object({
  customer_id: z.number().int().positive(),
  lead_id: z.number().int().positive().nullable().optional(),
  valid_until: z.string().trim().optional().default(''),
  payment_terms: z.string().trim().optional().default('Net 15 Days'),
  discount_amount: z.number().min(0).optional().default(0),
  additional_charges: z.number().min(0).optional().default(0),
  notes: z.string().trim().optional().default(''),
  terms_conditions: z.string().trim().optional().default(''),
  status: z
    .enum(['Draft', 'Sent', 'Viewed', 'Accepted', 'Rejected', 'Expired', 'Converted to Order'])
    .optional()
    .default('Draft'),
  items: z.array(lineItemSchema).min(1, 'Add at least one item'),
});

router.get('/quotations', requirePermission('quotations.manage'), (_req, res) => {
  const quotations = db
    .prepare(
      `SELECT q.*, c.name as customer_name, c.organization_name, c.phone as customer_phone, c.email as customer_email, c.gstin as customer_gstin, c.billing_address
       FROM quotations q
       INNER JOIN customers c ON q.customer_id = c.id
       ORDER BY q.id DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  const items = db.prepare(`SELECT * FROM quotation_items`).all() as Array<Record<string, unknown>>;
  const map = new Map<number, Array<Record<string, unknown>>>();
  for (const it of items) {
    const qid = Number(it['quotation_id']);
    const arr = map.get(qid) ?? [];
    arr.push(it);
    map.set(qid, arr);
  }
  res.json({ quotations: quotations.map((q) => ({ ...q, items: map.get(Number(q['id'])) ?? [] })) });
});

router.post('/quotations', requirePermission('quotations.manage'), (req: AuthRequest, res) => {
  const parsed = quotationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid quotation data' });
    return;
  }
  const d = parsed.data;
  const quotation = withTransaction(() => {
    const prefix = getSettingValue('quotation_prefix', 'DE-QT-');
    const qNum = nextSequentialCode(prefix, 'quotations', 'quotation_number');

    let subtotal = 0;
    let itemDiscountSum = 0;
    let totalGst = 0;
    const computedItems = d.items.map((it) => {
      const gross = it.quantity * it.unit_price;
      const itemDisc = (gross * it.discount_percent) / 100;
      const taxable = gross - itemDisc;
      const taxAmt = (taxable * it.gst_rate) / 100;
      subtotal += gross;
      itemDiscountSum += itemDisc;
      totalGst += taxAmt;
      return {
        ...it,
        tax_amount: Number(taxAmt.toFixed(2)),
        line_total: Number((taxable + taxAmt).toFixed(2)),
      };
    });

    const totalDiscount = Number((itemDiscountSum + d.discount_amount).toFixed(2));
    const taxableAmount = Math.max(0, Number((subtotal - totalDiscount).toFixed(2)));
    // Proportionally adjust GST if header discount applied
    const ratio = subtotal - itemDiscountSum > 0 ? Math.max(0, taxableAmount / (subtotal - itemDiscountSum)) : 1;
    const gstAmount = Number((totalGst * ratio).toFixed(2));
    const grandTotal = Number((taxableAmount + gstAmount + d.additional_charges).toFixed(2));

    const info = db
      .prepare(
        `INSERT INTO quotations (
          quotation_number, customer_id, lead_id, status, valid_until, payment_terms,
          subtotal, discount_amount, taxable_amount, gst_amount, additional_charges, grand_total,
          notes, terms_conditions, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        qNum,
        d.customer_id,
        d.lead_id ?? null,
        d.status,
        d.valid_until,
        d.payment_terms,
        Number(subtotal.toFixed(2)),
        totalDiscount,
        taxableAmount,
        gstAmount,
        d.additional_charges,
        grandTotal,
        d.notes,
        d.terms_conditions || getSettingValue('terms_and_conditions', ''),
        req.authUser!.id,
      );
    const qId = Number(info.lastInsertRowid);
    const insItem = db.prepare(
      `INSERT INTO quotation_items (quotation_id, product_id, product_name, sku, hsn_code, quantity, unit_price, discount_percent, gst_rate, tax_amount, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const ci of computedItems) {
      insItem.run(
        qId,
        ci.product_id ?? null,
        ci.product_name,
        ci.sku,
        ci.hsn_code,
        ci.quantity,
        ci.unit_price,
        ci.discount_percent,
        ci.gst_rate,
        ci.tax_amount,
        ci.line_total,
      );
    }

    if (d.lead_id && d.status === 'Sent') {
      db.prepare(`UPDATE leads SET status = 'Quotation Sent', updated_at = datetime('now') WHERE id = ?`).run(d.lead_id);
    }
    logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_QUOTATION', 'quotations', qId, `${qNum} · ₹${grandTotal}`);
    return db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(qId);
  });

  res.status(201).json({ quotation });
});

router.patch('/quotations/:id/status', requirePermission('quotations.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const status = String(req.body?.status ?? '');
  if (!['Draft', 'Sent', 'Viewed', 'Accepted', 'Rejected', 'Expired', 'Converted to Order'].includes(status)) {
    res.status(400).json({ error: 'Invalid quotation status' });
    return;
  }
  const q = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!q) {
    res.status(404).json({ error: 'Quotation not found' });
    return;
  }
  db.prepare(`UPDATE quotations SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, id);
  if (status === 'Accepted') {
    createNotification(
      'quotation_accepted',
      `Quotation Accepted: ${String(q['quotation_number'])}`,
      `Quotation valued at ₹${Number(q['grand_total']).toLocaleString('en-IN')} is ready to convert to Sales Order.`,
      'quotations',
      id,
    );
  }
  logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_QUOTATION_STATUS', 'quotations', id, status);
  res.json({ success: true });
});

router.post('/quotations/:id/convert-order', requirePermission('orders.manage'), (req: AuthRequest, res) => {
  const qId = Number(req.params['id']);
  try {
    const order = withTransaction(() => {
      const q = db.prepare(`SELECT * FROM quotations WHERE id = ?`).get(qId) as Record<string, unknown> | undefined;
      if (!q) throw new Error('QUOTATION_NOT_FOUND');
      const existingOrder = db.prepare(`SELECT id, order_number FROM sales_orders WHERE quotation_id = ?`).get(qId) as
        | { id: number; order_number: string }
        | undefined;
      if (existingOrder) throw new Error(`ALREADY_CONVERTED:${existingOrder.order_number}`);

      const cust = db.prepare(`SELECT shipping_address, billing_address FROM customers WHERE id = ?`).get(Number(q['customer_id'])) as
        | { shipping_address: string; billing_address: string }
        | undefined;
      const orderPrefix = getSettingValue('order_prefix', 'DE-ORD-');
      const orderNumber = nextSequentialCode(orderPrefix, 'sales_orders', 'order_number');
      const today = new Date().toISOString().slice(0, 10);

      const info = db
        .prepare(
          `INSERT INTO sales_orders (
            order_number, customer_id, quotation_id, status, payment_status, delivery_address,
            order_date, subtotal, discount_amount, tax_amount, additional_charges, total_amount, internal_notes, created_by
          ) VALUES (?, ?, ?, 'Pending', 'Unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          orderNumber,
          Number(q['customer_id']),
          qId,
          cust?.shipping_address || cust?.billing_address || '',
          today,
          Number(q['subtotal']),
          Number(q['discount_amount']),
          Number(q['gst_amount']),
          Number(q['additional_charges']),
          Number(q['grand_total']),
          `Converted from Quotation ${String(q['quotation_number'])}`,
          req.authUser!.id,
        );
      const orderId = Number(info.lastInsertRowid);
      const qItems = db.prepare(`SELECT * FROM quotation_items WHERE quotation_id = ?`).all(qId) as Array<Record<string, unknown>>;
      const insItem = db.prepare(
        `INSERT INTO sales_order_items (order_id, product_id, product_name, sku, hsn_code, quantity, unit_price, gst_rate, tax_amount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const qi of qItems) {
        insItem.run(
          orderId,
          qi['product_id'],
          qi['product_name'],
          qi['sku'],
          qi['hsn_code'],
          qi['quantity'],
          qi['unit_price'],
          qi['gst_rate'],
          qi['tax_amount'],
          qi['line_total'],
        );
      }

      db.prepare(`UPDATE quotations SET status = 'Converted to Order', updated_at = datetime('now') WHERE id = ?`).run(qId);
      createNotification(
        'new_order',
        `New Order ${orderNumber}`,
        `Converted from Quotation ${String(q['quotation_number'])} (₹${Number(q['grand_total']).toLocaleString('en-IN')}).`,
        'orders',
        orderId,
      );
      logAudit(req.authUser!.id, req.authUser!.email, 'CONVERT_QUOTATION_TO_ORDER', 'sales_orders', orderId, orderNumber);
      return db.prepare(`SELECT * FROM sales_orders WHERE id = ?`).get(orderId);
    });
    res.status(201).json({ order });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'QUOTATION_NOT_FOUND') {
        res.status(404).json({ error: 'Quotation not found' });
        return;
      }
      if (err.message.startsWith('ALREADY_CONVERTED:')) {
        res.status(409).json({ error: `Already converted to order ${err.message.split(':')[1]}` });
        return;
      }
    }
    res.status(500).json({ error: 'Failed to convert quotation to order' });
  }
});

// --- SALES ORDERS ---
router.get('/orders', requirePermission('orders.manage'), (_req, res) => {
  const orders = db
    .prepare(
      `SELECT so.*, c.name as customer_name, c.organization_name, c.phone as customer_phone, c.gstin as customer_gstin
       FROM sales_orders so
       INNER JOIN customers c ON so.customer_id = c.id
       ORDER BY so.id DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  const items = db.prepare(`SELECT * FROM sales_order_items`).all() as Array<Record<string, unknown>>;
  const map = new Map<number, Array<Record<string, unknown>>>();
  for (const it of items) {
    const oid = Number(it['order_id']);
    const arr = map.get(oid) ?? [];
    arr.push(it);
    map.set(oid, arr);
  }
  const invoices = db.prepare(`SELECT id, order_id, invoice_number, status, outstanding_amount FROM invoices WHERE status != 'Cancelled'`).all() as Array<Record<string, unknown>>;
  const invMap = new Map<number, Record<string, unknown>>();
  for (const inv of invoices) {
    if (inv['order_id']) invMap.set(Number(inv['order_id']), inv);
  }

  res.json({
    orders: orders.map((o) => ({
      ...o,
      items: map.get(Number(o['id'])) ?? [],
      invoice: invMap.get(Number(o['id'])) ?? null,
    })),
  });
});

router.post('/orders', requirePermission('orders.manage'), (req: AuthRequest, res) => {
  const customerId = Number(req.body?.customer_id);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!customerId || !items.length) {
    res.status(400).json({ error: 'Customer and at least one item are required' });
    return;
  }

  const order = withTransaction(() => {
    const prefix = getSettingValue('order_prefix', 'DE-ORD-');
    const orderNumber = nextSequentialCode(prefix, 'sales_orders', 'order_number');
    let subtotal = 0;
    let taxAmount = 0;
    const discountAmount = Math.max(0, Number(req.body?.discount_amount ?? 0));
    const additionalCharges = Math.max(0, Number(req.body?.additional_charges ?? 0));

    const prepared = items.map((it: Record<string, unknown>) => {
      const qty = Math.max(1, Math.trunc(Number(it['quantity'] ?? 1)));
      const price = Math.max(0, Number(it['unit_price'] ?? 0));
      const gst = Math.max(0, Number(it['gst_rate'] ?? 0));
      const base = qty * price;
      const tax = (base * gst) / 100;
      subtotal += base;
      taxAmount += tax;
      return {
        product_id: it['product_id'] ? Number(it['product_id']) : null,
        product_name: String(it['product_name'] ?? ''),
        sku: String(it['sku'] ?? ''),
        hsn_code: String(it['hsn_code'] ?? ''),
        quantity: qty,
        unit_price: price,
        gst_rate: gst,
        tax_amount: Number(tax.toFixed(2)),
        line_total: Number((base + tax).toFixed(2)),
      };
    });

    const totalAmount = Math.max(0, Number((subtotal - discountAmount + taxAmount + additionalCharges).toFixed(2)));
    const info = db
      .prepare(
        `INSERT INTO sales_orders (
          order_number, customer_id, status, payment_status, delivery_address, order_date,
          expected_delivery_date, subtotal, discount_amount, tax_amount, additional_charges, total_amount,
          internal_notes, created_by
        ) VALUES (?, ?, 'Pending', 'Unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        orderNumber,
        customerId,
        String(req.body?.delivery_address ?? ''),
        String(req.body?.order_date ?? new Date().toISOString().slice(0, 10)),
        String(req.body?.expected_delivery_date ?? ''),
        Number(subtotal.toFixed(2)),
        discountAmount,
        Number(taxAmount.toFixed(2)),
        additionalCharges,
        totalAmount,
        String(req.body?.internal_notes ?? ''),
        req.authUser!.id,
      );
    const orderId = Number(info.lastInsertRowid);
    const insItem = db.prepare(
      `INSERT INTO sales_order_items (order_id, product_id, product_name, sku, hsn_code, quantity, unit_price, gst_rate, tax_amount, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const pi of prepared) {
      insItem.run(orderId, pi.product_id, pi.product_name, pi.sku, pi.hsn_code, pi.quantity, pi.unit_price, pi.gst_rate, pi.tax_amount, pi.line_total);
    }

    createNotification(
      'new_order',
      `New Order ${orderNumber}`,
      `Sales order created for ₹${totalAmount.toLocaleString('en-IN')}.`,
      'orders',
      orderId,
    );
    logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_ORDER', 'sales_orders', orderId, orderNumber);
    return db.prepare(`SELECT * FROM sales_orders WHERE id = ?`).get(orderId);
  });

  res.status(201).json({ order });
});

router.patch('/orders/:id/status', requirePermission('orders.manage'), (req: AuthRequest, res) => {
  const orderId = Number(req.params['id']);
  const nextStatus = String(req.body?.status ?? '');
  const validStatuses = ['Pending', 'Confirmed', 'Processing', 'Ready for Dispatch', 'Dispatched', 'Delivered', 'Cancelled'];
  if (!validStatuses.includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid order status' });
    return;
  }

  try {
    const updated = withTransaction(() => {
      const order = db.prepare(`SELECT * FROM sales_orders WHERE id = ?`).get(orderId) as Record<string, unknown> | undefined;
      if (!order) throw new Error('ORDER_NOT_FOUND');

      const items = db.prepare(`SELECT * FROM sales_order_items WHERE order_id = ?`).all(orderId) as Array<Record<string, unknown>>;
      const deductStatuses = ['Confirmed', 'Processing', 'Ready for Dispatch', 'Dispatched', 'Delivered'];
      const alreadyDeducted = Number(order['stock_deducted']) === 1;

      // Single-deduction stock policy
      if (deductStatuses.includes(nextStatus) && !alreadyDeducted) {
        for (const it of items) {
          if (!it['product_id']) continue;
          const pid = Number(it['product_id']);
          const qty = Number(it['quantity']);
          const prod = db.prepare(`SELECT name, current_stock, allow_negative_override FROM products WHERE id = ?`).get(pid) as
            | { name: string; current_stock: number; allow_negative_override: number }
            | undefined;
          if (!prod) continue;
          const nextStock = prod.current_stock - qty;
          if (nextStock < 0 && !prod.allow_negative_override) {
            throw new Error(`INSUFFICIENT_STOCK:${prod.name} (Available ${prod.current_stock}, Need ${qty})`);
          }
          db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStock, pid);
          db.prepare(
            `INSERT INTO stock_movements (product_id, transaction_type, quantity, previous_stock, updated_stock, reason, reference_type, reference_id, reference_number, user_id)
             VALUES (?, 'Stock Out', ?, ?, ?, 'Sales Order Confirmed', 'sales_order', ?, ?, ?)`,
          ).run(pid, -qty, prod.current_stock, nextStock, orderId, String(order['order_number']), req.authUser!.id);
          checkAndTriggerLowStockAlert(pid);
        }
        db.prepare(`UPDATE sales_orders SET stock_deducted = 1 WHERE id = ?`).run(orderId);
      }

      // Safe cancellation reversal
      if (nextStatus === 'Cancelled' && alreadyDeducted) {
        for (const it of items) {
          if (!it['product_id']) continue;
          const pid = Number(it['product_id']);
          const qty = Number(it['quantity']);
          const prod = db.prepare(`SELECT current_stock FROM products WHERE id = ?`).get(pid) as
            | { current_stock: number }
            | undefined;
          if (!prod) continue;
          const nextStock = prod.current_stock + qty;
          db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStock, pid);
          db.prepare(
            `INSERT INTO stock_movements (product_id, transaction_type, quantity, previous_stock, updated_stock, reason, reference_type, reference_id, reference_number, user_id)
             VALUES (?, 'Stock In', ?, ?, ?, 'Sales Order Cancelled Reversal', 'sales_order', ?, ?, ?)`,
          ).run(pid, qty, prod.current_stock, nextStock, orderId, String(order['order_number']), req.authUser!.id);
        }
        db.prepare(`UPDATE sales_orders SET stock_deducted = 0 WHERE id = ?`).run(orderId);
      }

      db.prepare(`UPDATE sales_orders SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStatus, orderId);
      logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_ORDER_STATUS', 'sales_orders', orderId, nextStatus);
      return db.prepare(`SELECT * FROM sales_orders WHERE id = ?`).get(orderId);
    });
    res.json({ order: updated });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'ORDER_NOT_FOUND') {
        res.status(404).json({ error: 'Order not found' });
        return;
      }
      if (err.message.startsWith('INSUFFICIENT_STOCK:')) {
        res.status(400).json({ error: `Cannot confirm order — insufficient stock for ${err.message.replace('INSUFFICIENT_STOCK:', '')}` });
        return;
      }
    }
    res.status(500).json({ error: 'Failed to update order status' });
  }
});

router.post('/orders/:id/invoice', requirePermission('invoices.manage'), (req: AuthRequest, res) => {
  const orderId = Number(req.params['id']);
  try {
    const invoice = withTransaction(() => {
      const order = db.prepare(`SELECT * FROM sales_orders WHERE id = ?`).get(orderId) as Record<string, unknown> | undefined;
      if (!order) throw new Error('ORDER_NOT_FOUND');
      const existing = db
        .prepare(`SELECT invoice_number FROM invoices WHERE order_id = ? AND status != 'Cancelled'`)
        .get(orderId) as { invoice_number: string } | undefined;
      if (existing) throw new Error(`INVOICE_EXISTS:${existing.invoice_number}`);

      const prefix = getSettingValue('invoice_prefix', 'DE-INV-');
      const invoiceNumber = nextSequentialCode(prefix, 'invoices', 'invoice_number');
      const today = new Date().toISOString().slice(0, 10);
      const dueDate = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
      const grandTotal = Number(order['total_amount']);

      const info = db
        .prepare(
          `INSERT INTO invoices (
            invoice_number, order_id, customer_id, status, issue_date, due_date,
            subtotal, discount_amount, gst_amount, shipping_charges, grand_total, amount_paid, outstanding_amount, notes, created_by
          ) VALUES (?, ?, ?, 'Issued', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(
          invoiceNumber,
          orderId,
          Number(order['customer_id']),
          today,
          dueDate,
          Number(order['subtotal']),
          Number(order['discount_amount']),
          Number(order['tax_amount']),
          Number(order['additional_charges']),
          grandTotal,
          grandTotal,
          `Generated from Order ${String(order['order_number'])}`,
          req.authUser!.id,
        );
      const invId = Number(info.lastInsertRowid);
      const items = db.prepare(`SELECT * FROM sales_order_items WHERE order_id = ?`).all(orderId) as Array<Record<string, unknown>>;
      const insItem = db.prepare(
        `INSERT INTO invoice_items (invoice_id, product_id, product_name, hsn_code, quantity, unit_price, gst_rate, tax_amount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const it of items) {
        insItem.run(invId, it['product_id'], it['product_name'], it['hsn_code'], it['quantity'], it['unit_price'], it['gst_rate'], it['tax_amount'], it['line_total']);
      }
      logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_INVOICE', 'invoices', invId, invoiceNumber);
      return db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invId);
    });
    res.status(201).json({ invoice });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'ORDER_NOT_FOUND') {
        res.status(404).json({ error: 'Order not found' });
        return;
      }
      if (err.message.startsWith('INVOICE_EXISTS:')) {
        res.status(409).json({ error: `Invoice ${err.message.split(':')[1]} already exists for this order` });
        return;
      }
    }
    res.status(500).json({ error: 'Failed to generate invoice' });
  }
});

// --- INVOICES & PAYMENTS ---
router.get('/invoices', requirePermission('invoices.manage'), (_req, res) => {
  // Flag overdue invoices automatically where due_date < today and still unpaid/partially paid
  const today = new Date().toISOString().slice(0, 10);
  db.prepare(
    `UPDATE invoices SET status = 'Overdue', updated_at = datetime('now')
     WHERE status IN ('Issued', 'Partially Paid') AND due_date != '' AND due_date < ? AND outstanding_amount > 0`,
  ).run(today);

  const invoices = db
    .prepare(
      `SELECT i.*, c.name as customer_name, c.organization_name, c.phone as customer_phone, c.email as customer_email, c.gstin as customer_gstin, c.billing_address,
              so.order_number
       FROM invoices i
       INNER JOIN customers c ON i.customer_id = c.id
       LEFT JOIN sales_orders so ON i.order_id = so.id
       ORDER BY i.id DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  const items = db.prepare(`SELECT * FROM invoice_items`).all() as Array<Record<string, unknown>>;
  const map = new Map<number, Array<Record<string, unknown>>>();
  for (const it of items) {
    const iid = Number(it['invoice_id']);
    const arr = map.get(iid) ?? [];
    arr.push(it);
    map.set(iid, arr);
  }
  res.json({ invoices: invoices.map((inv) => ({ ...inv, items: map.get(Number(inv['id'])) ?? [] })) });
});

router.post('/invoices', requirePermission('invoices.manage'), (req: AuthRequest, res) => {
  const customerId = Number(req.body?.customer_id);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!customerId || !items.length) {
    res.status(400).json({ error: 'Customer and items are required' });
    return;
  }

  const invoice = withTransaction(() => {
    const prefix = getSettingValue('invoice_prefix', 'DE-INV-');
    const invoiceNumber = nextSequentialCode(prefix, 'invoices', 'invoice_number');
    let subtotal = 0;
    let gstAmount = 0;
    const discountAmount = Math.max(0, Number(req.body?.discount_amount ?? 0));
    const shippingCharges = Math.max(0, Number(req.body?.shipping_charges ?? 0));

    const prepared = items.map((it: Record<string, unknown>) => {
      const qty = Math.max(1, Math.trunc(Number(it['quantity'] ?? 1)));
      const price = Math.max(0, Number(it['unit_price'] ?? 0));
      const gst = Math.max(0, Number(it['gst_rate'] ?? 0));
      const base = qty * price;
      const tax = (base * gst) / 100;
      subtotal += base;
      gstAmount += tax;
      return {
        product_id: it['product_id'] ? Number(it['product_id']) : null,
        product_name: String(it['product_name'] ?? ''),
        hsn_code: String(it['hsn_code'] ?? ''),
        quantity: qty,
        unit_price: price,
        gst_rate: gst,
        tax_amount: Number(tax.toFixed(2)),
        line_total: Number((base + tax).toFixed(2)),
      };
    });

    const grandTotal = Math.max(0, Number((subtotal - discountAmount + gstAmount + shippingCharges).toFixed(2)));
    const info = db
      .prepare(
        `INSERT INTO invoices (
          invoice_number, customer_id, status, issue_date, due_date, subtotal, discount_amount, gst_amount,
          shipping_charges, grand_total, amount_paid, outstanding_amount, notes, created_by
        ) VALUES (?, ?, 'Issued', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      .run(
        invoiceNumber,
        customerId,
        String(req.body?.issue_date ?? new Date().toISOString().slice(0, 10)),
        String(req.body?.due_date ?? new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10)),
        Number(subtotal.toFixed(2)),
        discountAmount,
        Number(gstAmount.toFixed(2)),
        shippingCharges,
        grandTotal,
        grandTotal,
        String(req.body?.notes ?? ''),
        req.authUser!.id,
      );
    const invId = Number(info.lastInsertRowid);
    const insItem = db.prepare(
      `INSERT INTO invoice_items (invoice_id, product_id, product_name, hsn_code, quantity, unit_price, gst_rate, tax_amount, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const pi of prepared) {
      insItem.run(invId, pi.product_id, pi.product_name, pi.hsn_code, pi.quantity, pi.unit_price, pi.gst_rate, pi.tax_amount, pi.line_total);
    }
    logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_INVOICE', 'invoices', invId, invoiceNumber);
    return db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invId);
  });
  res.status(201).json({ invoice });
});

router.get('/payments', requirePermission('payments.manage'), (_req, res) => {
  const payments = db
    .prepare(
      `SELECT p.*, c.name as customer_name, c.organization_name, i.invoice_number, u.full_name as recorded_by_name
       FROM payments p
       INNER JOIN customers c ON p.customer_id = c.id
       LEFT JOIN invoices i ON p.invoice_id = i.id
       LEFT JOIN users u ON p.recorded_by = u.id
       ORDER BY p.id DESC`,
    )
    .all();
  res.json({ payments });
});

router.post('/payments', requirePermission('payments.manage'), (req: AuthRequest, res) => {
  const customerId = Number(req.body?.customer_id);
  const invoiceId = req.body?.invoice_id ? Number(req.body.invoice_id) : null;
  const amount = Number(req.body?.amount ?? 0);
  const isRefund = Boolean(req.body?.is_refund);
  const method = String(req.body?.payment_method ?? 'UPI');

  if (!customerId || amount <= 0) {
    res.status(400).json({ error: 'Customer and positive payment amount are required' });
    return;
  }

  try {
    const payment = withTransaction(() => {
      let orderId: number | null = req.body?.order_id ? Number(req.body.order_id) : null;
      if (invoiceId) {
        const inv = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId) as Record<string, unknown> | undefined;
        if (!inv) throw new Error('INVOICE_NOT_FOUND');
        if (inv['status'] === 'Cancelled') throw new Error('INVOICE_CANCELLED');
        if (!isRefund && amount > Number(inv['outstanding_amount']) + 0.01) {
          throw new Error(`OVERPAYMENT:${Number(inv['outstanding_amount']).toFixed(2)}`);
        }
        orderId = inv['order_id'] ? Number(inv['order_id']) : orderId;
      }

      const payNumber = nextSequentialCode('DE-PAY-', 'payments', 'payment_number');
      const info = db
        .prepare(
          `INSERT INTO payments (payment_number, customer_id, invoice_id, order_id, amount, is_refund, payment_method, transaction_ref, payment_date, notes, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          payNumber,
          customerId,
          invoiceId,
          orderId,
          amount,
          isRefund ? 1 : 0,
          method,
          String(req.body?.transaction_ref ?? ''),
          String(req.body?.payment_date ?? new Date().toISOString().slice(0, 10)),
          String(req.body?.notes ?? ''),
          req.authUser!.id,
        );

      if (invoiceId) {
        const ledger = db
          .prepare(
            `SELECT COALESCE(SUM(CASE WHEN is_refund = 0 THEN amount ELSE -amount END), 0) as net_paid
             FROM payments WHERE invoice_id = ?`,
          )
          .get(invoiceId) as { net_paid: number };
        const inv = db.prepare(`SELECT grand_total, order_id FROM invoices WHERE id = ?`).get(invoiceId) as {
          grand_total: number;
          order_id: number | null;
        };
        const paid = Math.max(0, Number(ledger.net_paid.toFixed(2)));
        const outstanding = Math.max(0, Number((inv.grand_total - paid).toFixed(2)));
        const nextInvStatus = outstanding <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Issued';

        db.prepare(
          `UPDATE invoices SET amount_paid = ?, outstanding_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
        ).run(paid, outstanding, nextInvStatus, invoiceId);

        if (inv.order_id) {
          const orderPayStatus = outstanding <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid';
          db.prepare(`UPDATE sales_orders SET payment_status = ?, updated_at = datetime('now') WHERE id = ?`).run(
            orderPayStatus,
            inv.order_id,
          );
        }
      }

      logAudit(
        req.authUser!.id,
        req.authUser!.email,
        isRefund ? 'RECORD_REFUND' : 'RECORD_PAYMENT',
        'payments',
        Number(info.lastInsertRowid),
        `${payNumber} · ₹${amount} (${method})`,
      );
      return db.prepare(`SELECT * FROM payments WHERE id = ?`).get(Number(info.lastInsertRowid));
    });
    res.status(201).json({ payment });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'INVOICE_NOT_FOUND') {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }
      if (err.message === 'INVOICE_CANCELLED') {
        res.status(400).json({ error: 'Cannot record payment against a cancelled invoice' });
        return;
      }
      if (err.message.startsWith('OVERPAYMENT:')) {
        res.status(400).json({ error: `Payment exceeds invoice outstanding balance (₹${err.message.split(':')[1]})` });
        return;
      }
    }
    res.status(500).json({ error: 'Failed to record payment' });
  }
});

// --- EXPENSES ---
router.get('/expenses', requirePermission('reports.view'), (_req, res) => {
  const expenses = db.prepare(`SELECT * FROM expenses ORDER BY expense_date DESC, id DESC`).all();
  res.json({ expenses });
});

router.post('/expenses', requirePermission('reports.view'), (req: AuthRequest, res) => {
  const title = String(req.body?.title ?? '').trim();
  const amount = Number(req.body?.amount ?? 0);
  if (!title || amount <= 0) {
    res.status(400).json({ error: 'Expense title and positive amount are required' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO expenses (title, category, amount, expense_date, reference_no, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      title,
      String(req.body?.category ?? 'Operations'),
      amount,
      String(req.body?.expense_date ?? new Date().toISOString().slice(0, 10)),
      String(req.body?.reference_no ?? ''),
      String(req.body?.notes ?? ''),
      req.authUser!.id,
    );
  res.status(201).json({ expense: db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(Number(info.lastInsertRowid)) });
});

// --- REPORTS & ANALYTICS ---
router.get('/reports', requirePermission('reports.view'), (req, res) => {
  const from = String(req.query['from'] ?? '2000-01-01');
  const to = String(req.query['to'] ?? '2099-12-31');

  const invoicedRevenue = (
    db
      .prepare(`SELECT COALESCE(SUM(grand_total), 0) as total FROM invoices WHERE status != 'Cancelled' AND issue_date BETWEEN ? AND ?`)
      .get(from, to) as { total: number }
  ).total;

  const cashReceived = (
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN is_refund = 0 THEN amount ELSE -amount END), 0) as total
         FROM payments WHERE payment_date BETWEEN ? AND ?`,
      )
      .get(from, to) as { total: number }
  ).total;

  const outstandingReceivables = (
    db
      .prepare(`SELECT COALESCE(SUM(outstanding_amount), 0) as total FROM invoices WHERE status NOT IN ('Cancelled', 'Paid')`)
      .get() as { total: number }
  ).total;

  const purchaseExpenses = (
    db
      .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM purchase_orders WHERE order_date BETWEEN ? AND ?`)
      .get(from, to) as { total: number }
  ).total;

  const operatingExpenses = (
    db
      .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE expense_date BETWEEN ? AND ?`)
      .get(from, to) as { total: number }
  ).total;

  // Estimated COGS from sold items using current purchase_price
  const estimatedCogs = (
    db
      .prepare(
        `SELECT COALESCE(SUM(soi.quantity * COALESCE(p.purchase_price, 0)), 0) as cogs
         FROM sales_order_items soi
         INNER JOIN sales_orders so ON soi.order_id = so.id
         LEFT JOIN products p ON soi.product_id = p.id
         WHERE so.status != 'Cancelled' AND so.order_date BETWEEN ? AND ?`,
      )
      .get(from, to) as { cogs: number }
  ).cogs;

  const customerSales = db
    .prepare(
      `SELECT c.customer_code, c.name, c.organization_name, c.customer_type,
              COUNT(so.id) as order_count,
              COALESCE(SUM(so.total_amount), 0) as total_sales
       FROM customers c
       LEFT JOIN sales_orders so ON so.customer_id = c.id AND so.status != 'Cancelled' AND so.order_date BETWEEN ? AND ?
       WHERE c.is_archived = 0
       GROUP BY c.id
       HAVING order_count > 0
       ORDER BY total_sales DESC`,
    )
    .all(from, to);

  const productSales = db
    .prepare(
      `SELECT soi.product_name, soi.sku,
              SUM(soi.quantity) as units_sold,
              COALESCE(SUM(soi.line_total), 0) as total_revenue
       FROM sales_order_items soi
       INNER JOIN sales_orders so ON soi.order_id = so.id
       WHERE so.status != 'Cancelled' AND so.order_date BETWEEN ? AND ?
       GROUP BY soi.product_name, soi.sku
       ORDER BY total_revenue DESC`,
    )
    .all(from, to);

  const leadSummary = db
    .prepare(
      `SELECT source, status, COUNT(*) as count
       FROM leads WHERE date(created_at) BETWEEN ? AND ?
       GROUP BY source, status`,
    )
    .all(from, to);

  const inventorySummary = db
    .prepare(
      `SELECT p.product_code, p.name, p.sku, p.current_stock, p.min_stock_level, p.purchase_price,
              (p.current_stock * p.purchase_price) as stock_cost_value
       FROM products p WHERE p.visibility != 'Archived' ORDER BY p.current_stock ASC`,
    )
    .all();

  res.json({
    financial: {
      invoicedRevenue,
      cashReceived,
      outstandingReceivables,
      purchaseExpenses,
      operatingExpenses,
      estimatedCogs,
      estimatedGrossProfit: Number((invoicedRevenue - estimatedCogs - operatingExpenses).toFixed(2)),
    },
    customerSales,
    productSales,
    leadSummary,
    inventorySummary,
  });
});

// --- SYSTEM: STAFF, PERMISSIONS, AUDIT LOGS, SETTINGS, AUTHORIZED EXPORT ---
router.get('/staff', requirePermission('staff.manage'), (_req, res) => {
  const users = db
    .prepare(`SELECT id, uid, full_name, email, phone, role_key, is_active, two_fa_enabled, last_login_at, created_at FROM users ORDER BY id ASC`)
    .all();
  const roles = db.prepare(`SELECT * FROM roles`).all();
  const permissions = db.prepare(`SELECT * FROM permissions ORDER BY module, key`).all();
  const userOverrides = db.prepare(`SELECT * FROM user_permissions`).all();
  res.json({ users, roles, permissions, userOverrides });
});

router.post('/staff', requirePermission('staff.manage'), (req: AuthRequest, res) => {
  const fullName = String(req.body?.full_name ?? '').trim();
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const phone = String(req.body?.phone ?? '').trim();
  const roleKey = String(req.body?.role_key ?? 'sales_staff');
  const password = String(req.body?.password ?? '');

  if (!fullName || !email || password.length < 8) {
    res.status(400).json({ error: 'Name, valid email, and password (8+ chars) are required' });
    return;
  }
  if (!['admin', 'sales_staff', 'inventory_staff'].includes(roleKey)) {
    res.status(400).json({ error: 'Invalid staff role selected' });
    return;
  }
  const dup = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(email);
  if (dup) {
    res.status(409).json({ error: 'A user with this email already exists' });
    return;
  }
  const uid = `staff_${crypto.randomUUID().slice(0, 8)}`;
  const info = db
    .prepare(
      `INSERT INTO users (uid, full_name, email, phone, password_hash, role_key, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)`,
    )
    .run(uid, fullName, email, phone, hashPassword(password), roleKey);
  logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_STAFF', 'users', Number(info.lastInsertRowid), `${email} (${roleKey})`);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.patch('/staff/:id', requirePermission('staff.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (target['role_key'] === 'owner' && req.body?.is_active === false) {
    res.status(400).json({ error: 'Cannot deactivate the primary Owner account' });
    return;
  }
  db.prepare(`UPDATE users SET role_key = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
    target['role_key'] === 'owner' ? 'owner' : req.body?.role_key ?? target['role_key'],
    req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : target['is_active'],
    id,
  );
  logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_STAFF', 'users', id, `Updated role/status`);
  res.json({ success: true });
});

router.post('/staff/:id/reset-token', requirePermission('staff.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  const expires = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
  db.prepare(`UPDATE users SET reset_token_hash = ?, reset_token_expires = ? WHERE id = ?`).run(
    hashPassword(code),
    expires,
    id,
  );
  logAudit(req.authUser!.id, req.authUser!.email, 'GENERATE_RESET_CODE', 'users', id, 'Issued 2-hour one-time reset code');
  res.json({ resetCode: code, expiresAt: expires });
});

router.put('/staff/:id/permissions', requirePermission('staff.manage'), (req: AuthRequest, res) => {
  const userId = Number(req.params['id']);
  const overrides = Array.isArray(req.body?.overrides) ? req.body.overrides : [];
  withTransaction(() => {
    db.prepare(`DELETE FROM user_permissions WHERE user_id = ?`).run(userId);
    const ins = db.prepare(`INSERT INTO user_permissions (user_id, permission_key, allowed) VALUES (?, ?, ?)`);
    for (const ov of overrides) {
      ins.run(userId, String(ov.permission_key), ov.allowed ? 1 : 0);
    }
  });
  logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_PERMISSIONS', 'users', userId, `${overrides.length} overrides`);
  res.json({ success: true });
});

router.get('/audit-logs', requirePermission('audit.view'), (_req, res) => {
  const logs = db.prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 250`).all();
  res.json({ logs });
});

router.get('/settings', requirePermission('settings.manage'), (_req, res) => {
  const bizRows = db.prepare(`SELECT key, value FROM business_settings`).all() as Array<{ key: string; value: string }>;
  const webRows = db.prepare(`SELECT key, value FROM website_settings`).all() as Array<{ key: string; value: string }>;
  const business: Record<string, string> = {};
  for (const r of bizRows) {
    if (r.key.endsWith('_hash') || r.key.startsWith('internal_')) continue;
    business[r.key] = r.value;
  }
  const website: Record<string, unknown> = {};
  for (const r of webRows) {
    try {
      website[r.key] = r.value.startsWith('[') || r.value.startsWith('{') ? JSON.parse(r.value) : r.value;
    } catch {
      website[r.key] = r.value;
    }
  }
  res.json({ business, website });
});

router.put('/settings/business', requirePermission('settings.manage'), (req: AuthRequest, res) => {
  const entries = Object.entries(req.body ?? {}).filter(([k]) => !k.endsWith('_hash') && !k.startsWith('internal_'));
  const upsert = db.prepare(
    `INSERT INTO business_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  );
  withTransaction(() => {
    for (const [k, v] of entries) {
      upsert.run(k, String(v ?? ''));
    }
  });
  logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_BUSINESS_SETTINGS', 'business_settings', '', `${entries.length} fields`);
  res.json({ success: true });
});

router.put('/settings/website', requirePermission('settings.manage'), (req: AuthRequest, res) => {
  const entries = Object.entries(req.body ?? {});
  const upsert = db.prepare(
    `INSERT INTO website_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  );
  withTransaction(() => {
    for (const [k, v] of entries) {
      upsert.run(k, typeof v === 'string' ? v : JSON.stringify(v));
    }
  });
  logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_WEBSITE_SETTINGS', 'website_settings', '', `${entries.length} fields`);
  res.json({ success: true });
});

router.get('/export/database', requirePermission('settings.manage'), (req: AuthRequest, res) => {
  if (req.authUser!.role_key !== 'owner') {
    res.status(403).json({ error: 'Only the Owner can export the full business backup' });
    return;
  }
  const tables = [
    'customers',
    'leads',
    'product_categories',
    'products',
    'stock_movements',
    'suppliers',
    'purchase_orders',
    'quotations',
    'sales_orders',
    'invoices',
    'payments',
    'expenses',
    'tasks',
    'communications',
    'business_settings',
    'website_settings',
  ];
  const dump: Record<string, unknown[]> = {};
  for (const t of tables) {
    if (t === 'business_settings') {
      dump[t] = db
        .prepare(`SELECT * FROM business_settings WHERE key NOT LIKE '%_hash' AND key NOT LIKE 'internal_%'`)
        .all();
    } else {
      dump[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
  }
  logAudit(req.authUser!.id, req.authUser!.email, 'EXPORT_BACKUP', 'database', '', 'Owner exported JSON backup');
  res.json({ exportedAt: new Date().toISOString(), data: dump });
});

export default router;
