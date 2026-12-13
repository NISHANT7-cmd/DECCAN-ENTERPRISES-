import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  createNotification,
  deleteManyDocs,
  findDocs,
  findOneAndUpdateDoc,
  findOneDoc,
  insertDoc,
  logAudit,
  nextSequentialCode,
  nowIso,
  todayDate,
  updateOneDoc,
  upsertDoc,
  withStoreTransaction,
} from '../store.ts';
import { type AuthRequest, asyncHandler, hashPassword, requireAuth, requirePermission } from '../auth.ts';
import { checkAndTriggerLowStockAlert } from './catalogInventory.ts';

const router = Router();
router.use(requireAuth);

async function getSettingValue(key: string, fallback: string): Promise<string> {
  const row = await findOneDoc('business_settings', { key });
  return row?.['value'] ? String(row['value']) : fallback;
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

router.get(
  '/quotations',
  requirePermission('quotations.manage'),
  asyncHandler(async (_req, res) => {
    const [rawQuotations, customers, items] = await Promise.all([
      findDocs('quotations', {}, { sort: { id: -1 } }),
      findDocs('customers'),
      findDocs('quotation_items'),
    ]);
    const custMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const itemMap = new Map<number, Array<Record<string, unknown>>>();
    for (const it of items) {
      const qid = Number(it['quotation_id']);
      const arr = itemMap.get(qid) ?? [];
      arr.push(it);
      itemMap.set(qid, arr);
    }

    const quotations = rawQuotations
      .map((q) => {
        const cust = custMap.get(Number(q['customer_id']));
        if (!cust) return null;
        return {
          ...q,
          customer_name: cust['name'],
          organization_name: cust['organization_name'],
          customer_phone: cust['phone'],
          customer_email: cust['email'],
          customer_gstin: cust['gstin'],
          billing_address: cust['billing_address'],
          items: itemMap.get(Number(q['id'])) ?? [],
        };
      })
      .filter(Boolean);

    res.json({ quotations });
  }),
);

router.post(
  '/quotations',
  requirePermission('quotations.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = quotationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid quotation data' });
      return;
    }
    const d = parsed.data;
    const quotation = await withStoreTransaction(async () => {
      const prefix = await getSettingValue('quotation_prefix', 'DE-QT-');
      const qNum = await nextSequentialCode(prefix, 'quotations');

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
      const ratio = subtotal - itemDiscountSum > 0 ? Math.max(0, taxableAmount / (subtotal - itemDiscountSum)) : 1;
      const gstAmount = Number((totalGst * ratio).toFixed(2));
      const grandTotal = Number((taxableAmount + gstAmount + d.additional_charges).toFixed(2));
      const defaultTerms = d.terms_conditions || (await getSettingValue('terms_and_conditions', ''));
      const now = nowIso();

      const createdQ = await insertDoc('quotations', {
        quotation_number: qNum,
        customer_id: d.customer_id,
        lead_id: d.lead_id ?? null,
        status: d.status,
        valid_until: d.valid_until,
        payment_terms: d.payment_terms,
        subtotal: Number(subtotal.toFixed(2)),
        discount_amount: totalDiscount,
        taxable_amount: taxableAmount,
        gst_amount: gstAmount,
        additional_charges: d.additional_charges,
        grand_total: grandTotal,
        notes: d.notes,
        terms_conditions: defaultTerms,
        created_by: req.authUser!.id,
        created_at: now,
        updated_at: now,
      });

      const qId = Number(createdQ['id']);
      for (const ci of computedItems) {
        await insertDoc('quotation_items', {
          quotation_id: qId,
          product_id: ci.product_id ?? null,
          product_name: ci.product_name,
          sku: ci.sku,
          hsn_code: ci.hsn_code,
          quantity: ci.quantity,
          unit_price: ci.unit_price,
          discount_percent: ci.discount_percent,
          gst_rate: ci.gst_rate,
          tax_amount: ci.tax_amount,
          line_total: ci.line_total,
        });
      }

      if (d.lead_id && d.status === 'Sent') {
        await updateOneDoc('leads', { id: d.lead_id }, { status: 'Quotation Sent', updated_at: now });
      }
      await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_QUOTATION', 'quotations', qId, `${qNum} · ₹${grandTotal}`);
      return createdQ;
    });

    res.status(201).json({ quotation });
  }),
);

router.patch(
  '/quotations/:id/status',
  requirePermission('quotations.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const status = String(req.body?.status ?? '');
    if (!['Draft', 'Sent', 'Viewed', 'Accepted', 'Rejected', 'Expired', 'Converted to Order'].includes(status)) {
      res.status(400).json({ error: 'Invalid quotation status' });
      return;
    }
    const q = await findOneDoc('quotations', { id });
    if (!q) {
      res.status(404).json({ error: 'Quotation not found' });
      return;
    }
    await updateOneDoc('quotations', { id }, { status, updated_at: nowIso() });
    if (status === 'Accepted') {
      await createNotification(
        'quotation_accepted',
        `Quotation Accepted: ${String(q['quotation_number'])}`,
        `Quotation valued at ₹${Number(q['grand_total']).toLocaleString('en-IN')} is ready to convert to Sales Order.`,
        'quotations',
        id,
      );
    }
    await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_QUOTATION_STATUS', 'quotations', id, status);
    res.json({ success: true });
  }),
);

router.post(
  '/quotations/:id/convert-order',
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const qId = Number(req.params['id']);
    try {
      const order = await withStoreTransaction(async () => {
        const q = await findOneDoc('quotations', { id: qId });
        if (!q) throw new Error('QUOTATION_NOT_FOUND');
        const existingOrder = await findOneDoc('sales_orders', { quotation_id: qId });
        if (existingOrder) throw new Error(`ALREADY_CONVERTED:${String(existingOrder['order_number'])}`);

        const cust = await findOneDoc('customers', { id: Number(q['customer_id']) });
        const orderPrefix = await getSettingValue('order_prefix', 'DE-ORD-');
        const orderNumber = await nextSequentialCode(orderPrefix, 'sales_orders');
        const today = todayDate();
        const now = nowIso();

        const createdOrder = await insertDoc('sales_orders', {
          order_number: orderNumber,
          customer_id: Number(q['customer_id']),
          quotation_id: qId,
          status: 'Pending',
          payment_status: 'Unpaid',
          delivery_address: String(cust?.['shipping_address'] || cust?.['billing_address'] || ''),
          order_date: today,
          expected_delivery_date: '',
          subtotal: Number(q['subtotal']),
          discount_amount: Number(q['discount_amount']),
          tax_amount: Number(q['gst_amount']),
          additional_charges: Number(q['additional_charges']),
          total_amount: Number(q['grand_total']),
          stock_deducted: 0,
          internal_notes: `Converted from Quotation ${String(q['quotation_number'])}`,
          created_by: req.authUser!.id,
          created_at: now,
          updated_at: now,
        });
        const orderId = Number(createdOrder['id']);
        const qItems = await findDocs('quotation_items', { quotation_id: qId });
        for (const qi of qItems) {
          await insertDoc('sales_order_items', {
            order_id: orderId,
            product_id: qi['product_id'] ?? null,
            product_name: qi['product_name'],
            sku: qi['sku'] ?? '',
            hsn_code: qi['hsn_code'] ?? '',
            quantity: qi['quantity'],
            unit_price: qi['unit_price'],
            gst_rate: qi['gst_rate'],
            tax_amount: qi['tax_amount'],
            line_total: qi['line_total'],
          });
        }

        await updateOneDoc('quotations', { id: qId }, { status: 'Converted to Order', updated_at: now });
        await createNotification(
          'new_order',
          `New Order ${orderNumber}`,
          `Converted from Quotation ${String(q['quotation_number'])} (₹${Number(q['grand_total']).toLocaleString('en-IN')}).`,
          'orders',
          orderId,
        );
        await logAudit(req.authUser!.id, req.authUser!.email, 'CONVERT_QUOTATION_TO_ORDER', 'sales_orders', orderId, orderNumber);
        return createdOrder;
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
      throw err;
    }
  }),
);

// --- SALES ORDERS ---
router.get(
  '/orders',
  requirePermission('orders.manage'),
  asyncHandler(async (_req, res) => {
    const [rawOrders, customers, items, invoices] = await Promise.all([
      findDocs('sales_orders', {}, { sort: { id: -1 } }),
      findDocs('customers'),
      findDocs('sales_order_items'),
      findDocs('invoices', { status: { $ne: 'Cancelled' } }),
    ]);

    const custMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const itemMap = new Map<number, Array<Record<string, unknown>>>();
    for (const it of items) {
      const oid = Number(it['order_id']);
      const arr = itemMap.get(oid) ?? [];
      arr.push(it);
      itemMap.set(oid, arr);
    }
    const invMap = new Map<number, Record<string, unknown>>();
    for (const inv of invoices) {
      if (inv['order_id']) {
        invMap.set(Number(inv['order_id']), {
          id: inv['id'],
          order_id: inv['order_id'],
          invoice_number: inv['invoice_number'],
          status: inv['status'],
          outstanding_amount: inv['outstanding_amount'],
        });
      }
    }

    const orders = rawOrders
      .map((o) => {
        const cust = custMap.get(Number(o['customer_id']));
        if (!cust) return null;
        const oid = Number(o['id']);
        return {
          ...o,
          customer_name: cust['name'],
          organization_name: cust['organization_name'],
          customer_phone: cust['phone'],
          customer_gstin: cust['gstin'],
          items: itemMap.get(oid) ?? [],
          invoice: invMap.get(oid) ?? null,
        };
      })
      .filter(Boolean);

    res.json({ orders });
  }),
);

router.post(
  '/orders',
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const customerId = Number(req.body?.customer_id);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!customerId || !items.length) {
      res.status(400).json({ error: 'Customer and at least one item are required' });
      return;
    }

    const order = await withStoreTransaction(async () => {
      const prefix = await getSettingValue('order_prefix', 'DE-ORD-');
      const orderNumber = await nextSequentialCode(prefix, 'sales_orders');
      let subtotal = 0;
      let taxAmount = 0;
      const discountAmount = Math.max(0, Number(req.body?.discount_amount ?? 0));
      const additionalCharges = Math.max(0, Number(req.body?.additional_charges ?? 0));

      const prepared = (items as Array<Record<string, unknown>>).map((it) => {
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
      const now = nowIso();
      const createdOrder = await insertDoc('sales_orders', {
        order_number: orderNumber,
        customer_id: customerId,
        quotation_id: null,
        status: 'Pending',
        payment_status: 'Unpaid',
        delivery_address: String(req.body?.delivery_address ?? ''),
        order_date: String(req.body?.order_date ?? todayDate()),
        expected_delivery_date: String(req.body?.expected_delivery_date ?? ''),
        subtotal: Number(subtotal.toFixed(2)),
        discount_amount: discountAmount,
        tax_amount: Number(taxAmount.toFixed(2)),
        additional_charges: additionalCharges,
        total_amount: totalAmount,
        stock_deducted: 0,
        internal_notes: String(req.body?.internal_notes ?? ''),
        created_by: req.authUser!.id,
        created_at: now,
        updated_at: now,
      });
      const orderId = Number(createdOrder['id']);
      for (const pi of prepared) {
        await insertDoc('sales_order_items', {
          order_id: orderId,
          product_id: pi.product_id,
          product_name: pi.product_name,
          sku: pi.sku,
          hsn_code: pi.hsn_code,
          quantity: pi.quantity,
          unit_price: pi.unit_price,
          gst_rate: pi.gst_rate,
          tax_amount: pi.tax_amount,
          line_total: pi.line_total,
        });
      }

      await createNotification(
        'new_order',
        `New Order ${orderNumber}`,
        `Sales order created for ₹${totalAmount.toLocaleString('en-IN')}.`,
        'orders',
        orderId,
      );
      await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_ORDER', 'sales_orders', orderId, orderNumber);
      return createdOrder;
    });

    res.status(201).json({ order });
  }),
);

router.patch(
  '/orders/:id/status',
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const orderId = Number(req.params['id']);
    const nextStatus = String(req.body?.status ?? '');
    const validStatuses = ['Pending', 'Confirmed', 'Processing', 'Ready for Dispatch', 'Dispatched', 'Delivered', 'Cancelled'];
    if (!validStatuses.includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid order status' });
      return;
    }

    try {
      const updated = await withStoreTransaction(async () => {
        const order = await findOneDoc('sales_orders', { id: orderId });
        if (!order) throw new Error('ORDER_NOT_FOUND');

        const items = await findDocs('sales_order_items', { order_id: orderId });
        const deductStatuses = ['Confirmed', 'Processing', 'Ready for Dispatch', 'Dispatched', 'Delivered'];
        const alreadyDeducted = Number(order['stock_deducted'] ?? 0) === 1;
        const now = nowIso();

        // Single-deduction stock policy (atomic claim + validation)
        if (deductStatuses.includes(nextStatus) && !alreadyDeducted) {
          const claimed = await findOneAndUpdateDoc(
            'sales_orders',
            { id: orderId, stock_deducted: 0 },
            { stock_deducted: 1 },
          );
          if (claimed) {
            try {
              const plannedUpdates: Array<{ pid: number; qty: number; currentStock: number; nextStock: number }> = [];
              for (const it of items) {
                if (!it['product_id']) continue;
                const pid = Number(it['product_id']);
                const qty = Number(it['quantity']);
                const prod = await findOneDoc('products', { id: pid });
                if (!prod) continue;
                const currentStock = Number(prod['current_stock']);
                const nextStock = currentStock - qty;
                if (nextStock < 0 && !Number(prod['allow_negative_override'])) {
                  throw new Error(`INSUFFICIENT_STOCK:${String(prod['name'])} (Available ${currentStock}, Need ${qty})`);
                }
                plannedUpdates.push({ pid, qty, currentStock, nextStock });
              }

              for (const u of plannedUpdates) {
                await updateOneDoc('products', { id: u.pid }, { current_stock: u.nextStock, updated_at: now });
                await insertDoc('stock_movements', {
                  product_id: u.pid,
                  transaction_type: 'Stock Out',
                  quantity: -u.qty,
                  previous_stock: u.currentStock,
                  updated_stock: u.nextStock,
                  reason: 'Sales Order Confirmed',
                  reference_type: 'sales_order',
                  reference_id: orderId,
                  reference_number: String(order['order_number']),
                  user_id: req.authUser!.id,
                  created_at: now,
                });
                await checkAndTriggerLowStockAlert(u.pid);
              }
            } catch (err) {
              await updateOneDoc('sales_orders', { id: orderId }, { stock_deducted: 0 });
              throw err;
            }
          }
        }

        // Safe cancellation reversal
        if (nextStatus === 'Cancelled' && alreadyDeducted) {
          const reversedClaim = await findOneAndUpdateDoc(
            'sales_orders',
            { id: orderId, stock_deducted: 1 },
            { stock_deducted: 0 },
          );
          if (reversedClaim) {
            for (const it of items) {
              if (!it['product_id']) continue;
              const pid = Number(it['product_id']);
              const qty = Number(it['quantity']);
              const prod = await findOneDoc('products', { id: pid });
              if (!prod) continue;
              const prevStock = Number(prod['current_stock']);
              const nextStock = prevStock + qty;
              await updateOneDoc('products', { id: pid }, { current_stock: nextStock, updated_at: now });
              await insertDoc('stock_movements', {
                product_id: pid,
                transaction_type: 'Stock In',
                quantity: qty,
                previous_stock: prevStock,
                updated_stock: nextStock,
                reason: 'Sales Order Cancelled Reversal',
                reference_type: 'sales_order',
                reference_id: orderId,
                reference_number: String(order['order_number']),
                user_id: req.authUser!.id,
                created_at: now,
              });
            }
          }
        }

        await updateOneDoc('sales_orders', { id: orderId }, { status: nextStatus, updated_at: now });
        await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_ORDER_STATUS', 'sales_orders', orderId, nextStatus);
        return findOneDoc('sales_orders', { id: orderId });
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
      throw err;
    }
  }),
);

router.post(
  '/orders/:id/invoice',
  requirePermission('invoices.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const orderId = Number(req.params['id']);
    try {
      const invoice = await withStoreTransaction(async () => {
        const order = await findOneDoc('sales_orders', { id: orderId });
        if (!order) throw new Error('ORDER_NOT_FOUND');
        const existing = await findOneDoc('invoices', { order_id: orderId, status: { $ne: 'Cancelled' } });
        if (existing) throw new Error(`INVOICE_EXISTS:${String(existing['invoice_number'])}`);

        const prefix = await getSettingValue('invoice_prefix', 'DE-INV-');
        const invoiceNumber = await nextSequentialCode(prefix, 'invoices');
        const today = todayDate();
        const dueDate = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
        const grandTotal = Number(order['total_amount']);
        const now = nowIso();

        const createdInv = await insertDoc('invoices', {
          invoice_number: invoiceNumber,
          order_id: orderId,
          customer_id: Number(order['customer_id']),
          status: 'Issued',
          issue_date: today,
          due_date: dueDate,
          subtotal: Number(order['subtotal']),
          discount_amount: Number(order['discount_amount']),
          gst_amount: Number(order['tax_amount']),
          shipping_charges: Number(order['additional_charges']),
          grand_total: grandTotal,
          amount_paid: 0,
          outstanding_amount: grandTotal,
          notes: `Generated from Order ${String(order['order_number'])}`,
          created_by: req.authUser!.id,
          created_at: now,
          updated_at: now,
        });
        const invId = Number(createdInv['id']);
        const items = await findDocs('sales_order_items', { order_id: orderId });
        for (const it of items) {
          await insertDoc('invoice_items', {
            invoice_id: invId,
            product_id: it['product_id'] ?? null,
            product_name: it['product_name'],
            hsn_code: it['hsn_code'] ?? '',
            quantity: it['quantity'],
            unit_price: it['unit_price'],
            gst_rate: it['gst_rate'],
            tax_amount: it['tax_amount'],
            line_total: it['line_total'],
          });
        }
        await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_INVOICE', 'invoices', invId, invoiceNumber);
        return createdInv;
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
      throw err;
    }
  }),
);

// --- INVOICES & PAYMENTS ---
router.get(
  '/invoices',
  requirePermission('invoices.manage'),
  asyncHandler(async (_req, res) => {
    const today = todayDate();
    const now = nowIso();
    const allInvoices = await findDocs('invoices', {}, { sort: { id: -1 } });

    for (const inv of allInvoices) {
      const st = String(inv['status']);
      const dueDate = String(inv['due_date'] ?? '');
      const outstanding = Number(inv['outstanding_amount'] ?? 0);
      if ((st === 'Issued' || st === 'Partially Paid') && dueDate !== '' && dueDate < today && outstanding > 0) {
        await updateOneDoc('invoices', { id: Number(inv['id']) }, { status: 'Overdue', updated_at: now });
        inv['status'] = 'Overdue';
      }
    }

    const [customers, orders, items] = await Promise.all([
      findDocs('customers'),
      findDocs('sales_orders'),
      findDocs('invoice_items'),
    ]);
    const custMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const orderMap = new Map(orders.map((o) => [Number(o['id']), String(o['order_number'] ?? '')]));
    const itemMap = new Map<number, Array<Record<string, unknown>>>();
    for (const it of items) {
      const iid = Number(it['invoice_id']);
      const arr = itemMap.get(iid) ?? [];
      arr.push(it);
      itemMap.set(iid, arr);
    }

    const invoices = allInvoices
      .map((inv) => {
        const cust = custMap.get(Number(inv['customer_id']));
        if (!cust) return null;
        return {
          ...inv,
          customer_name: cust['name'],
          organization_name: cust['organization_name'],
          customer_phone: cust['phone'],
          customer_email: cust['email'],
          customer_gstin: cust['gstin'],
          billing_address: cust['billing_address'],
          order_number: inv['order_id'] ? orderMap.get(Number(inv['order_id'])) ?? null : null,
          items: itemMap.get(Number(inv['id'])) ?? [],
        };
      })
      .filter(Boolean);

    res.json({ invoices });
  }),
);

router.post(
  '/invoices',
  requirePermission('invoices.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const customerId = Number(req.body?.customer_id);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!customerId || !items.length) {
      res.status(400).json({ error: 'Customer and items are required' });
      return;
    }

    const invoice = await withStoreTransaction(async () => {
      const prefix = await getSettingValue('invoice_prefix', 'DE-INV-');
      const invoiceNumber = await nextSequentialCode(prefix, 'invoices');
      let subtotal = 0;
      let gstAmount = 0;
      const discountAmount = Math.max(0, Number(req.body?.discount_amount ?? 0));
      const shippingCharges = Math.max(0, Number(req.body?.shipping_charges ?? 0));

      const prepared = (items as Array<Record<string, unknown>>).map((it) => {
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
      const now = nowIso();
      const createdInv = await insertDoc('invoices', {
        invoice_number: invoiceNumber,
        order_id: null,
        customer_id: customerId,
        status: 'Issued',
        issue_date: String(req.body?.issue_date ?? todayDate()),
        due_date: String(req.body?.due_date ?? new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10)),
        subtotal: Number(subtotal.toFixed(2)),
        discount_amount: discountAmount,
        gst_amount: Number(gstAmount.toFixed(2)),
        shipping_charges: shippingCharges,
        grand_total: grandTotal,
        amount_paid: 0,
        outstanding_amount: grandTotal,
        notes: String(req.body?.notes ?? ''),
        created_by: req.authUser!.id,
        created_at: now,
        updated_at: now,
      });
      const invId = Number(createdInv['id']);
      for (const pi of prepared) {
        await insertDoc('invoice_items', {
          invoice_id: invId,
          product_id: pi.product_id,
          product_name: pi.product_name,
          hsn_code: pi.hsn_code,
          quantity: pi.quantity,
          unit_price: pi.unit_price,
          gst_rate: pi.gst_rate,
          tax_amount: pi.tax_amount,
          line_total: pi.line_total,
        });
      }
      await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_INVOICE', 'invoices', invId, invoiceNumber);
      return createdInv;
    });
    res.status(201).json({ invoice });
  }),
);

router.get(
  '/payments',
  requirePermission('payments.manage'),
  asyncHandler(async (_req, res) => {
    const [rawPayments, customers, invoices, users] = await Promise.all([
      findDocs('payments', {}, { sort: { id: -1 } }),
      findDocs('customers'),
      findDocs('invoices'),
      findDocs('users'),
    ]);
    const custMap = new Map(customers.map((c) => [Number(c['id']), c]));
    const invMap = new Map(invoices.map((i) => [Number(i['id']), String(i['invoice_number'] ?? '')]));
    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));

    const payments = rawPayments
      .map((p) => {
        const cust = custMap.get(Number(p['customer_id']));
        if (!cust) return null;
        return {
          ...p,
          customer_name: cust['name'],
          organization_name: cust['organization_name'],
          invoice_number: p['invoice_id'] ? invMap.get(Number(p['invoice_id'])) ?? null : null,
          recorded_by_name: p['recorded_by'] ? userMap.get(Number(p['recorded_by'])) ?? null : null,
        };
      })
      .filter(Boolean);

    res.json({ payments });
  }),
);

router.post(
  '/payments',
  requirePermission('payments.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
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
      const payment = await withStoreTransaction(async () => {
        let orderId: number | null = req.body?.order_id ? Number(req.body.order_id) : null;
        let invDoc: Record<string, unknown> | null = null;
        if (invoiceId) {
          invDoc = await findOneDoc('invoices', { id: invoiceId });
          if (!invDoc) throw new Error('INVOICE_NOT_FOUND');
          if (String(invDoc['status']) === 'Cancelled') throw new Error('INVOICE_CANCELLED');
          if (!isRefund && amount > Number(invDoc['outstanding_amount']) + 0.01) {
            throw new Error(`OVERPAYMENT:${Number(invDoc['outstanding_amount']).toFixed(2)}`);
          }
          orderId = invDoc['order_id'] ? Number(invDoc['order_id']) : orderId;
        }

        const payNumber = await nextSequentialCode('DE-PAY-', 'payments');
        const now = nowIso();
        const createdPayment = await insertDoc('payments', {
          payment_number: payNumber,
          customer_id: customerId,
          invoice_id: invoiceId,
          order_id: orderId,
          amount,
          is_refund: isRefund ? 1 : 0,
          payment_method: method,
          transaction_ref: String(req.body?.transaction_ref ?? ''),
          payment_date: String(req.body?.payment_date ?? todayDate()),
          notes: String(req.body?.notes ?? ''),
          recorded_by: req.authUser!.id,
          created_at: now,
        });

        if (invoiceId && invDoc) {
          const invPayments = await findDocs('payments', { invoice_id: invoiceId });
          const netPaid = invPayments.reduce(
            (s, p) => s + (Number(p['is_refund'] ?? 0) === 0 ? Number(p['amount'] ?? 0) : -Number(p['amount'] ?? 0)),
            0,
          );
          const paid = Math.max(0, Number(netPaid.toFixed(2)));
          const outstanding = Math.max(0, Number((Number(invDoc['grand_total']) - paid).toFixed(2)));
          const nextInvStatus = outstanding <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Issued';

          await updateOneDoc(
            'invoices',
            { id: invoiceId },
            { amount_paid: paid, outstanding_amount: outstanding, status: nextInvStatus, updated_at: now },
          );

          if (invDoc['order_id']) {
            const orderPayStatus = outstanding <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid';
            await updateOneDoc(
              'sales_orders',
              { id: Number(invDoc['order_id']) },
              { payment_status: orderPayStatus, updated_at: now },
            );
          }
        }

        await logAudit(
          req.authUser!.id,
          req.authUser!.email,
          isRefund ? 'RECORD_REFUND' : 'RECORD_PAYMENT',
          'payments',
          Number(createdPayment['id']),
          `${payNumber} · ₹${amount} (${method})`,
        );
        return createdPayment;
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
      throw err;
    }
  }),
);

// --- EXPENSES ---
router.get(
  '/expenses',
  requirePermission('reports.view'),
  asyncHandler(async (_req, res) => {
    const expenses = await findDocs('expenses', {}, { sort: { expense_date: -1, id: -1 } });
    res.json({ expenses });
  }),
);

router.post(
  '/expenses',
  requirePermission('reports.view'),
  asyncHandler(async (req: AuthRequest, res) => {
    const title = String(req.body?.title ?? '').trim();
    const amount = Number(req.body?.amount ?? 0);
    if (!title || amount <= 0) {
      res.status(400).json({ error: 'Expense title and positive amount are required' });
      return;
    }
    const expense = await insertDoc('expenses', {
      title,
      category: String(req.body?.category ?? 'Operations'),
      amount,
      expense_date: String(req.body?.expense_date ?? todayDate()),
      reference_no: String(req.body?.reference_no ?? ''),
      notes: String(req.body?.notes ?? ''),
      recorded_by: req.authUser!.id,
      created_at: nowIso(),
    });
    res.status(201).json({ expense });
  }),
);

// --- REPORTS & ANALYTICS ---
router.get(
  '/reports',
  requirePermission('reports.view'),
  asyncHandler(async (req, res) => {
    const from = String(req.query['from'] ?? '2000-01-01');
    const to = String(req.query['to'] ?? '2099-12-31');

    const [invoices, payments, purchaseOrders, expenses, orders, orderItems, products, customers, leads] =
      await Promise.all([
        findDocs('invoices'),
        findDocs('payments'),
        findDocs('purchase_orders'),
        findDocs('expenses'),
        findDocs('sales_orders'),
        findDocs('sales_order_items'),
        findDocs('products'),
        findDocs('customers', { is_archived: 0 }),
        findDocs('leads'),
      ]);

    const invoicedRevenue = invoices
      .filter((i) => String(i['status']) !== 'Cancelled' && String(i['issue_date'] ?? '') >= from && String(i['issue_date'] ?? '') <= to)
      .reduce((s, i) => s + Number(i['grand_total'] ?? 0), 0);

    const cashReceived = payments
      .filter((p) => String(p['payment_date'] ?? '') >= from && String(p['payment_date'] ?? '') <= to)
      .reduce((s, p) => s + (Number(p['is_refund'] ?? 0) === 0 ? Number(p['amount'] ?? 0) : -Number(p['amount'] ?? 0)), 0);

    const outstandingReceivables = invoices
      .filter((i) => !['Cancelled', 'Paid'].includes(String(i['status'])))
      .reduce((s, i) => s + Number(i['outstanding_amount'] ?? 0), 0);

    const purchaseExpenses = purchaseOrders
      .filter((po) => String(po['order_date'] ?? '') >= from && String(po['order_date'] ?? '') <= to)
      .reduce((s, po) => s + Number(po['total_amount'] ?? 0), 0);

    const operatingExpenses = expenses
      .filter((e) => String(e['expense_date'] ?? '') >= from && String(e['expense_date'] ?? '') <= to)
      .reduce((s, e) => s + Number(e['amount'] ?? 0), 0);

    const prodMap = new Map(products.map((p) => [Number(p['id']), p]));
    const matchingOrders = orders.filter(
      (o) => String(o['status']) !== 'Cancelled' && String(o['order_date'] ?? '') >= from && String(o['order_date'] ?? '') <= to,
    );
    const matchingOrderIds = new Set(matchingOrders.map((o) => Number(o['id'])));

    let estimatedCogs = 0;
    const prodSalesMap = new Map<string, { product_name: string; sku: string; units_sold: number; total_revenue: number }>();

    for (const soi of orderItems) {
      if (!matchingOrderIds.has(Number(soi['order_id']))) continue;
      const qty = Number(soi['quantity'] ?? 0);
      const pid = soi['product_id'] ? Number(soi['product_id']) : null;
      const prod = pid ? prodMap.get(pid) : undefined;
      estimatedCogs += qty * Number(prod?.['purchase_price'] ?? 0);

      const pName = String(soi['product_name'] ?? '');
      const sku = String(soi['sku'] ?? '');
      const key = `${pName}::${sku}`;
      const cur = prodSalesMap.get(key) ?? { product_name: pName, sku, units_sold: 0, total_revenue: 0 };
      cur.units_sold += qty;
      cur.total_revenue += Number(soi['line_total'] ?? 0);
      prodSalesMap.set(key, cur);
    }

    const custOrderStats = new Map<number, { order_count: number; total_sales: number }>();
    for (const o of matchingOrders) {
      const cid = Number(o['customer_id']);
      const cur = custOrderStats.get(cid) ?? { order_count: 0, total_sales: 0 };
      cur.order_count += 1;
      cur.total_sales += Number(o['total_amount'] ?? 0);
      custOrderStats.set(cid, cur);
    }
    const customerSales = customers
      .map((c) => {
        const st = custOrderStats.get(Number(c['id']));
        if (!st || st.order_count === 0) return null;
        return {
          customer_code: c['customer_code'],
          name: c['name'],
          organization_name: c['organization_name'],
          customer_type: c['customer_type'],
          order_count: st.order_count,
          total_sales: st.total_sales,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.total_sales - a.total_sales);

    const productSales = Array.from(prodSalesMap.values()).sort((a, b) => b.total_revenue - a.total_revenue);

    const leadGroupMap = new Map<string, { source: string; status: string; count: number }>();
    for (const l of leads) {
      const createdDate = String(l['created_at'] ?? '').slice(0, 10);
      if (createdDate < from || createdDate > to) continue;
      const source = String(l['source'] ?? 'Manual Entry');
      const status = String(l['status'] ?? 'New Lead');
      const k = `${source}::${status}`;
      const cur = leadGroupMap.get(k) ?? { source, status, count: 0 };
      cur.count += 1;
      leadGroupMap.set(k, cur);
    }
    const leadSummary = Array.from(leadGroupMap.values());

    const inventorySummary = products
      .filter((p) => String(p['visibility']) !== 'Archived')
      .sort((a, b) => Number(a['current_stock'] ?? 0) - Number(b['current_stock'] ?? 0))
      .map((p) => ({
        product_code: p['product_code'],
        name: p['name'],
        sku: p['sku'],
        current_stock: p['current_stock'],
        min_stock_level: p['min_stock_level'],
        purchase_price: p['purchase_price'],
        stock_cost_value: Number(p['current_stock'] ?? 0) * Number(p['purchase_price'] ?? 0),
      }));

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
  }),
);

// --- SYSTEM: STAFF, PERMISSIONS, AUDIT LOGS, SETTINGS, AUTHORIZED EXPORT ---
router.get(
  '/staff',
  requirePermission('staff.manage'),
  asyncHandler(async (_req, res) => {
    const [rawUsers, roles, permissions, userOverrides] = await Promise.all([
      findDocs('users', {}, { sort: { id: 1 } }),
      findDocs('roles'),
      findDocs('permissions', {}, { sort: { module: 1, key: 1 } }),
      findDocs('user_permissions'),
    ]);
    const users = rawUsers.map((u) => ({
      id: u['id'],
      uid: u['uid'],
      full_name: u['full_name'],
      email: u['email'],
      phone: u['phone'],
      role_key: u['role_key'],
      is_active: u['is_active'],
      two_fa_enabled: u['two_fa_enabled'],
      last_login_at: u['last_login_at'],
      created_at: u['created_at'],
    }));
    res.json({ users, roles, permissions, userOverrides });
  }),
);

router.post(
  '/staff',
  requirePermission('staff.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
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
    const dup = await findOneDoc('users', { email });
    if (dup) {
      res.status(409).json({ error: 'A user with this email already exists' });
      return;
    }
    const uid = `staff_${crypto.randomUUID().slice(0, 8)}`;
    const now = nowIso();
    const created = await insertDoc('users', {
      uid,
      full_name: fullName,
      email,
      phone,
      password_hash: hashPassword(password),
      role_key: roleKey,
      is_active: 1,
      two_fa_enabled: 0,
      last_login_at: null,
      reset_token_hash: null,
      reset_token_expires: null,
      created_at: now,
      updated_at: now,
    });
    const newId = Number(created['id']);
    await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_STAFF', 'users', newId, `${email} (${roleKey})`);
    res.status(201).json({ id: newId });
  }),
);

router.patch(
  '/staff/:id',
  requirePermission('staff.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const target = await findOneDoc('users', { id });
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (target['role_key'] === 'owner' && req.body?.is_active === false) {
      res.status(400).json({ error: 'Cannot deactivate the primary Owner account' });
      return;
    }
    await updateOneDoc(
      'users',
      { id },
      {
        role_key: target['role_key'] === 'owner' ? 'owner' : req.body?.role_key ?? target['role_key'],
        is_active: req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : target['is_active'],
        updated_at: nowIso(),
      },
    );
    await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_STAFF', 'users', id, `Updated role/status`);
    res.json({ success: true });
  }),
);

router.post(
  '/staff/:id/reset-token',
  requirePermission('staff.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expires = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    await updateOneDoc('users', { id }, { reset_token_hash: hashPassword(code), reset_token_expires: expires });
    await logAudit(req.authUser!.id, req.authUser!.email, 'GENERATE_RESET_CODE', 'users', id, 'Issued 2-hour one-time reset code');
    res.json({ resetCode: code, expiresAt: expires });
  }),
);

router.put(
  '/staff/:id/permissions',
  requirePermission('staff.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = Number(req.params['id']);
    const overrides = Array.isArray(req.body?.overrides) ? req.body.overrides : [];
    await withStoreTransaction(async () => {
      await deleteManyDocs('user_permissions', { user_id: userId });
      for (const ov of overrides) {
        await insertDoc('user_permissions', {
          user_id: userId,
          permission_key: String(ov.permission_key),
          allowed: ov.allowed ? 1 : 0,
        });
      }
    });
    await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_PERMISSIONS', 'users', userId, `${overrides.length} overrides`);
    res.json({ success: true });
  }),
);

router.get(
  '/audit-logs',
  requirePermission('audit.view'),
  asyncHandler(async (_req, res) => {
    const logs = await findDocs('audit_logs', {}, { sort: { id: -1 }, limit: 250 });
    res.json({ logs });
  }),
);

router.get(
  '/settings',
  requirePermission('settings.manage'),
  asyncHandler(async (_req, res) => {
    const [bizRows, webRows] = await Promise.all([
      findDocs('business_settings'),
      findDocs('website_settings'),
    ]);
    const business: Record<string, string> = {};
    for (const r of bizRows) {
      const k = String(r['key'] ?? '');
      if (k.endsWith('_hash') || k.startsWith('internal_')) continue;
      business[k] = String(r['value'] ?? '');
    }
    const website: Record<string, unknown> = {};
    for (const r of webRows) {
      const k = String(r['key'] ?? '');
      const v = String(r['value'] ?? '');
      try {
        website[k] = v.startsWith('[') || v.startsWith('{') ? JSON.parse(v) : v;
      } catch {
        website[k] = v;
      }
    }
    res.json({ business, website });
  }),
);

router.put(
  '/settings/business',
  requirePermission('settings.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const entries = Object.entries(req.body ?? {}).filter(([k]) => !k.endsWith('_hash') && !k.startsWith('internal_'));
    await withStoreTransaction(async () => {
      const now = nowIso();
      for (const [k, v] of entries) {
        await upsertDoc('business_settings', { key: k }, { key: k, value: String(v ?? ''), updated_at: now });
      }
    });
    await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_BUSINESS_SETTINGS', 'business_settings', '', `${entries.length} fields`);
    res.json({ success: true });
  }),
);

router.put(
  '/settings/website',
  requirePermission('settings.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const entries = Object.entries(req.body ?? {});
    await withStoreTransaction(async () => {
      const now = nowIso();
      for (const [k, v] of entries) {
        await upsertDoc(
          'website_settings',
          { key: k },
          { key: k, value: typeof v === 'string' ? v : JSON.stringify(v), updated_at: now },
        );
      }
    });
    await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_WEBSITE_SETTINGS', 'website_settings', '', `${entries.length} fields`);
    res.json({ success: true });
  }),
);

router.get(
  '/export/database',
  requirePermission('settings.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    if (req.authUser!.role_key !== 'owner') {
      res.status(403).json({ error: 'Only the Owner can export the full business backup' });
      return;
    }
    const collections = [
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
    for (const col of collections) {
      if (col === 'business_settings') {
        const rows = await findDocs('business_settings');
        dump[col] = rows.filter((r) => {
          const k = String(r['key'] ?? '');
          return !k.endsWith('_hash') && !k.startsWith('internal_');
        });
      } else {
        dump[col] = await findDocs(col);
      }
    }
    await logAudit(req.authUser!.id, req.authUser!.email, 'EXPORT_BACKUP', 'database', '', 'Owner exported JSON backup');
    res.json({ exportedAt: new Date().toISOString(), data: dump });
  }),
);

export default router;
