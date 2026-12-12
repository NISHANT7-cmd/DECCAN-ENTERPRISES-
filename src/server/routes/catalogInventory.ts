import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { createNotification, db, logAudit, nextSequentialCode, UPLOADS_DIR, withTransaction } from '../db.ts';
import { type AuthRequest, requireAuth, requirePermission } from '../auth.ts';

const router = Router();
router.use(requireAuth);

export function checkAndTriggerLowStockAlert(productId: number): void {
  const prod = db
    .prepare(`SELECT id, name, sku, current_stock, min_stock_level FROM products WHERE id = ?`)
    .get(productId) as
    | { id: number; name: string; sku: string; current_stock: number; min_stock_level: number }
    | undefined;
  if (!prod) return;

  if (prod.current_stock <= 0) {
    createNotification(
      'out_of_stock',
      `Out of Stock: ${prod.name}`,
      `${prod.sku} has reached 0 stock. Immediate purchase order recommended.`,
      'inventory',
      prod.id,
    );
    const existingTask = db
      .prepare(`SELECT id FROM tasks WHERE title LIKE ? AND status != 'Completed'`)
      .get(`Restock ${prod.sku}%`);
    if (!existingTask) {
      db.prepare(
        `INSERT INTO tasks (title, description, priority, status, due_date)
         VALUES (?, ?, 'Urgent', 'Pending', date('now', '+2 days'))`,
      ).run(`Restock ${prod.sku} (${prod.name})`, `Auto-generated purchase task because stock hit ${prod.current_stock}.`);
    }
  } else if (prod.current_stock <= prod.min_stock_level) {
    createNotification(
      'low_stock',
      `Low Stock Alert: ${prod.name}`,
      `${prod.sku} is at ${prod.current_stock} units (Minimum: ${prod.min_stock_level}).`,
      'inventory',
      prod.id,
    );
  }
}

// --- IMAGE UPLOAD (Validated MIME + Path Confinement) ---
router.post('/upload-image', requirePermission('products.manage'), (req: AuthRequest, res) => {
  const dataUrl = String(req.body?.dataUrl ?? '');
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are supported' });
    return;
  }
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Image size must be 5 MB or less' });
    return;
  }
  const filename = `${crypto.randomUUID()}.${ext}`;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid upload destination' });
    return;
  }
  fs.writeFileSync(resolved, buffer);
  const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  db.prepare(`INSERT OR REPLACE INTO uploaded_files (filename, mime_type, data_base64) VALUES (?, ?, ?)`).run(
    filename,
    mimeType,
    match[2],
  );
  logAudit(req.authUser!.id, req.authUser!.email, 'UPLOAD_IMAGE', 'uploads', filename, `${buffer.length} bytes`);
  res.status(201).json({ url: `/uploads/${filename}` });
});

// --- CATEGORIES ---
router.get('/categories', requirePermission('products.manage'), (_req, res) => {
  const categories = db
    .prepare(
      `SELECT pc.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = pc.id AND p.visibility != 'Archived') as product_count
       FROM product_categories pc ORDER BY pc.sort_order ASC, pc.name ASC`,
    )
    .all();
  res.json({ categories });
});

router.post('/categories', requirePermission('products.manage'), (req: AuthRequest, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) {
    res.status(400).json({ error: 'Category name is required' });
    return;
  }
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const dup = db.prepare(`SELECT id FROM product_categories WHERE slug = ? OR lower(name) = ?`).get(slug, name.toLowerCase());
  if (dup) {
    res.status(409).json({ error: 'Category already exists' });
    return;
  }
  const info = db
    .prepare(
      `INSERT INTO product_categories (name, slug, description, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)`,
    )
    .run(
      name,
      slug,
      String(req.body?.description ?? ''),
      String(req.body?.image_url ?? ''),
      Number(req.body?.sort_order ?? 0),
    );
  logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_CATEGORY', 'product_categories', Number(info.lastInsertRowid), name);
  res.status(201).json({ category: db.prepare(`SELECT * FROM product_categories WHERE id = ?`).get(Number(info.lastInsertRowid)) });
});

router.patch('/categories/:id', requirePermission('products.manage'), (req, res) => {
  const id = Number(req.params['id']);
  const existing = db.prepare(`SELECT * FROM product_categories WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }
  db.prepare(
    `UPDATE product_categories SET name = ?, description = ?, image_url = ?, sort_order = ?, is_active = ? WHERE id = ?`,
  ).run(
    req.body?.name ?? existing['name'],
    req.body?.description ?? existing['description'],
    req.body?.image_url ?? existing['image_url'],
    req.body?.sort_order ?? existing['sort_order'],
    req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing['is_active'],
    id,
  );
  res.json({ category: db.prepare(`SELECT * FROM product_categories WHERE id = ?`).get(id) });
});

router.delete('/categories/:id', requirePermission('products.manage'), (req, res) => {
  const id = Number(req.params['id']);
  db.prepare(`UPDATE products SET category_id = NULL WHERE category_id = ?`).run(id);
  db.prepare(`DELETE FROM product_categories WHERE id = ?`).run(id);
  res.json({ success: true });
});

// --- PRODUCTS ---
const productSchema = z.object({
  name: z.string().trim().min(2).max(180),
  sku: z.string().trim().min(2).max(60),
  barcode: z.string().trim().max(80).optional().default(''),
  category_id: z.number().int().positive().nullable().optional(),
  manufacturer: z.string().trim().max(120).optional().default(''),
  description: z.string().trim().max(2500).optional().default(''),
  specifications: z.string().trim().max(2000).optional().default(''),
  purchase_price: z.number().min(0).optional().default(0),
  selling_price: z.number().min(0).optional().default(0),
  wholesale_price: z.number().min(0).optional().default(0),
  gst_rate: z.number().min(0).max(28).optional().default(12),
  hsn_code: z.string().trim().max(20).optional().default(''),
  unit: z.string().trim().min(1).max(30).optional().default('Unit'),
  min_stock_level: z.number().int().min(0).optional().default(10),
  current_stock: z.number().int().min(0).optional().default(0),
  allow_negative_override: z.boolean().optional().default(false),
  visibility: z.enum(['Published', 'Draft', 'Archived']).optional().default('Draft'),
  is_featured: z.boolean().optional().default(false),
  images: z.array(z.string().trim()).optional(),
});

router.get('/products', requirePermission('products.manage'), (req, res) => {
  const search = String(req.query['search'] ?? '').trim();
  const categoryId = req.query['category_id'] ? Number(req.query['category_id']) : null;
  const visibility = String(req.query['visibility'] ?? '').trim();

  const where: string[] = [];
  const params: unknown[] = [];

  if (search) {
    where.push(`(p.name LIKE ? OR p.sku LIKE ? OR p.product_code LIKE ? OR p.manufacturer LIKE ? OR p.hsn_code LIKE ?)`);
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat, pat);
  }
  if (categoryId) {
    where.push(`p.category_id = ?`);
    params.push(categoryId);
  }
  if (visibility) {
    where.push(`p.visibility = ?`);
    params.push(visibility);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT p.*, pc.name as category_name
       FROM products p
       LEFT JOIN product_categories pc ON p.category_id = pc.id
       ${whereSql}
       ORDER BY p.id DESC`,
    )
    .all(...params) as Array<Record<string, unknown>>;

  const imgs = db
    .prepare(`SELECT product_id, image_url FROM product_images ORDER BY is_primary DESC, sort_order ASC`)
    .all() as Array<{ product_id: number; image_url: string }>;
  const imgMap = new Map<number, string[]>();
  for (const img of imgs) {
    const arr = imgMap.get(img.product_id) ?? [];
    arr.push(img.image_url);
    imgMap.set(img.product_id, arr);
  }

  const products = rows.map((r) => ({
    ...r,
    is_featured: Boolean(r['is_featured']),
    allow_negative_override: Boolean(r['allow_negative_override']),
    images: imgMap.get(Number(r['id'])) ?? [],
  }));

  res.json({ products });
});

router.post('/products', requirePermission('products.manage'), (req: AuthRequest, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid product details' });
    return;
  }
  const d = parsed.data;
  const dup = db.prepare(`SELECT id FROM products WHERE lower(sku) = ?`).get(d.sku.toLowerCase());
  if (dup) {
    res.status(409).json({ error: `SKU "${d.sku}" already exists` });
    return;
  }

  const product = withTransaction(() => {
    const code = nextSequentialCode('DE-PRD-', 'products', 'product_code');
    const info = db
      .prepare(
        `INSERT INTO products (
          product_code, name, sku, barcode, category_id, manufacturer, description, specifications,
          purchase_price, selling_price, wholesale_price, gst_rate, hsn_code, unit,
          min_stock_level, current_stock, allow_negative_override, visibility, is_featured
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        code,
        d.name,
        d.sku,
        d.barcode,
        d.category_id ?? null,
        d.manufacturer,
        d.description,
        d.specifications,
        d.purchase_price,
        d.selling_price,
        d.wholesale_price,
        d.gst_rate,
        d.hsn_code,
        d.unit,
        d.min_stock_level,
        d.current_stock,
        d.allow_negative_override ? 1 : 0,
        d.visibility,
        d.is_featured ? 1 : 0,
      );
    const id = Number(info.lastInsertRowid);
    if (d.images?.length) {
      const insImg = db.prepare(
        `INSERT INTO product_images (product_id, image_url, is_primary, sort_order) VALUES (?, ?, ?, ?)`,
      );
      d.images.forEach((url, idx) => insImg.run(id, url, idx === 0 ? 1 : 0, idx));
    }
    if (d.current_stock > 0) {
      db.prepare(
        `INSERT INTO stock_movements (product_id, transaction_type, quantity, previous_stock, updated_stock, reason, reference_type, reference_number, user_id)
         VALUES (?, 'Stock In', ?, 0, ?, 'Opening Stock', 'product', ?, ?)`,
      ).run(id, d.current_stock, d.current_stock, code, req.authUser!.id);
    }
    logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_PRODUCT', 'products', id, `${code} · ${d.name}`);
    return db.prepare(`SELECT * FROM products WHERE id = ?`).get(id);
  });

  res.status(201).json({ product });
});

router.patch('/products/:id', requirePermission('products.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const existing = db.prepare(`SELECT * FROM products WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid product update' });
    return;
  }
  const d = parsed.data;
  withTransaction(() => {
    db.prepare(
      `UPDATE products SET
        name = ?, sku = ?, barcode = ?, category_id = ?, manufacturer = ?, description = ?, specifications = ?,
        purchase_price = ?, selling_price = ?, wholesale_price = ?, gst_rate = ?, hsn_code = ?, unit = ?,
        min_stock_level = ?, allow_negative_override = ?, visibility = ?, is_featured = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      d.name ?? existing['name'],
      d.sku ?? existing['sku'],
      d.barcode ?? existing['barcode'],
      d.category_id !== undefined ? d.category_id : existing['category_id'],
      d.manufacturer ?? existing['manufacturer'],
      d.description ?? existing['description'],
      d.specifications ?? existing['specifications'],
      d.purchase_price ?? existing['purchase_price'],
      d.selling_price ?? existing['selling_price'],
      d.wholesale_price ?? existing['wholesale_price'],
      d.gst_rate ?? existing['gst_rate'],
      d.hsn_code ?? existing['hsn_code'],
      d.unit ?? existing['unit'],
      d.min_stock_level ?? existing['min_stock_level'],
      d.allow_negative_override !== undefined ? (d.allow_negative_override ? 1 : 0) : existing['allow_negative_override'],
      d.visibility ?? existing['visibility'],
      d.is_featured !== undefined ? (d.is_featured ? 1 : 0) : existing['is_featured'],
      id,
    );

    if (d.images) {
      db.prepare(`DELETE FROM product_images WHERE product_id = ?`).run(id);
      const insImg = db.prepare(
        `INSERT INTO product_images (product_id, image_url, is_primary, sort_order) VALUES (?, ?, ?, ?)`,
      );
      d.images.forEach((url, idx) => insImg.run(id, url, idx === 0 ? 1 : 0, idx));
    }
    logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_PRODUCT', 'products', id, String(d.name ?? existing['name']));
  });
  res.json({ product: db.prepare(`SELECT * FROM products WHERE id = ?`).get(id) });
});

router.post('/products/:id/duplicate', requirePermission('products.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const src = db.prepare(`SELECT * FROM products WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!src) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  const code = nextSequentialCode('DE-PRD-', 'products', 'product_code');
  const newSku = `${String(src['sku'])}-COPY-${Date.now().toString().slice(-4)}`;
  const info = db
    .prepare(
      `INSERT INTO products (
        product_code, name, sku, barcode, category_id, manufacturer, description, specifications,
        purchase_price, selling_price, wholesale_price, gst_rate, hsn_code, unit, min_stock_level,
        current_stock, visibility, is_featured
      ) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Draft', 0)`,
    )
    .run(
      code,
      `${String(src['name'])} (Copy)`,
      newSku,
      src['category_id'],
      src['manufacturer'],
      src['description'],
      src['specifications'],
      src['purchase_price'],
      src['selling_price'],
      src['wholesale_price'],
      src['gst_rate'],
      src['hsn_code'],
      src['unit'],
      src['min_stock_level'],
    );
  const newId = Number(info.lastInsertRowid);
  const imgs = db.prepare(`SELECT image_url, is_primary, sort_order FROM product_images WHERE product_id = ?`).all(id) as Array<{
    image_url: string;
    is_primary: number;
    sort_order: number;
  }>;
  for (const im of imgs) {
    db.prepare(`INSERT INTO product_images (product_id, image_url, is_primary, sort_order) VALUES (?, ?, ?, ?)`).run(
      newId,
      im.image_url,
      im.is_primary,
      im.sort_order,
    );
  }
  logAudit(req.authUser!.id, req.authUser!.email, 'DUPLICATE_PRODUCT', 'products', newId, `Duplicated from #${id}`);
  res.status(201).json({ product: db.prepare(`SELECT * FROM products WHERE id = ?`).get(newId) });
});

router.post('/products/bulk-update', requirePermission('products.manage'), (req: AuthRequest, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  const visibility = req.body?.visibility;
  if (!ids.length || !['Published', 'Draft', 'Archived'].includes(visibility)) {
    res.status(400).json({ error: 'Select products and a valid visibility status' });
    return;
  }
  const placeholders = ids.map(() => '?').join(',');
  db.prepare(`UPDATE products SET visibility = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`).run(
    visibility,
    ...ids,
  );
  logAudit(req.authUser!.id, req.authUser!.email, 'BULK_UPDATE_PRODUCTS', 'products', ids.join(','), `Set ${visibility}`);
  res.json({ updated: ids.length });
});

router.post('/products/import', requirePermission('products.manage'), (req: AuthRequest, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) {
    res.status(400).json({ error: 'No product rows provided' });
    return;
  }
  let imported = 0;
  let skipped = 0;
  withTransaction(() => {
    for (const raw of rows) {
      const name = String(raw.name ?? '').trim();
      const sku = String(raw.sku ?? '').trim();
      if (!name || !sku) {
        skipped++;
        continue;
      }
      const dup = db.prepare(`SELECT id FROM products WHERE lower(sku) = ?`).get(sku.toLowerCase());
      if (dup) {
        skipped++;
        continue;
      }
      const code = nextSequentialCode('DE-PRD-', 'products', 'product_code');
      db.prepare(
        `INSERT INTO products (
          product_code, name, sku, manufacturer, description, purchase_price, selling_price, wholesale_price,
          gst_rate, hsn_code, unit, min_stock_level, current_stock, visibility
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft')`,
      ).run(
        code,
        name,
        sku,
        String(raw.manufacturer ?? ''),
        String(raw.description ?? ''),
        Number(raw.purchase_price ?? 0),
        Number(raw.selling_price ?? 0),
        Number(raw.wholesale_price ?? 0),
        Number(raw.gst_rate ?? 12),
        String(raw.hsn_code ?? ''),
        String(raw.unit ?? 'Unit'),
        Math.max(0, Number(raw.min_stock_level ?? 10)),
        Math.max(0, Number(raw.current_stock ?? 0)),
      );
      imported++;
    }
  });
  logAudit(req.authUser!.id, req.authUser!.email, 'IMPORT_PRODUCTS', 'products', '', `Imported ${imported}, skipped ${skipped}`);
  res.json({ imported, skipped });
});

// --- INVENTORY MANAGEMENT ---
router.get('/inventory', requirePermission('inventory.manage'), (_req, res) => {
  const products = db
    .prepare(
      `SELECT p.id, p.product_code, p.name, p.sku, p.unit, p.current_stock, p.min_stock_level,
              p.purchase_price, p.wholesale_price, p.selling_price, p.allow_negative_override,
              p.visibility, pc.name as category_name
       FROM products p
       LEFT JOIN product_categories pc ON p.category_id = pc.id
       WHERE p.visibility != 'Archived'
       ORDER BY p.current_stock ASC, p.name ASC`,
    )
    .all() as Array<Record<string, unknown>>;

  const movements = db
    .prepare(
      `SELECT sm.*, p.name as product_name, p.sku, p.unit, u.full_name as user_name
       FROM stock_movements sm
       INNER JOIN products p ON sm.product_id = p.id
       LEFT JOIN users u ON sm.user_id = u.id
       ORDER BY sm.id DESC LIMIT 200`,
    )
    .all();

  const valuation = products.reduce<{ totalUnits: number; costValue: number; wholesaleValue: number }>(
    (acc, p) => {
      const qty = Math.max(0, Number(p['current_stock'] ?? 0));
      acc.totalUnits += qty;
      acc.costValue += qty * Number(p['purchase_price'] ?? 0);
      acc.wholesaleValue += qty * Number(p['wholesale_price'] ?? p['selling_price'] ?? 0);
      return acc;
    },
    { totalUnits: 0, costValue: 0, wholesaleValue: 0 },
  );

  res.json({ products, movements, valuation });
});

router.post('/inventory/adjust', requirePermission('inventory.manage'), (req: AuthRequest, res) => {
  const productId = Number(req.body?.product_id);
  const type = String(req.body?.transaction_type ?? '');
  const quantity = Math.trunc(Number(req.body?.quantity ?? 0));
  const reason = String(req.body?.reason ?? '').trim();
  const referenceNumber = String(req.body?.reference_number ?? '').trim();

  if (!productId || !['Stock In', 'Stock Out', 'Adjustment'].includes(type)) {
    res.status(400).json({ error: 'Valid product and transaction type required' });
    return;
  }
  if (!reason) {
    res.status(400).json({ error: 'A reason is mandatory for every stock adjustment' });
    return;
  }
  if (quantity === 0 || (type !== 'Adjustment' && quantity < 0)) {
    res.status(400).json({ error: 'Quantity must be non-zero' });
    return;
  }

  try {
    const updatedProduct = withTransaction(() => {
      const prod = db.prepare(`SELECT * FROM products WHERE id = ?`).get(productId) as Record<string, unknown> | undefined;
      if (!prod) throw new Error('PRODUCT_NOT_FOUND');

      const prevStock = Number(prod['current_stock']);
      let delta = quantity;
      if (type === 'Stock Out') delta = -Math.abs(quantity);
      if (type === 'Stock In') delta = Math.abs(quantity);
      const nextStock = prevStock + delta;

      if (nextStock < 0 && !prod['allow_negative_override']) {
        throw new Error(`NEGATIVE_STOCK:${prevStock}`);
      }

      db.prepare(`UPDATE products SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
        nextStock,
        productId,
      );

      db.prepare(
        `INSERT INTO stock_movements (product_id, transaction_type, quantity, previous_stock, updated_stock, reason, reference_type, reference_number, user_id)
         VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, ?)`,
      ).run(productId, type, delta, prevStock, nextStock, reason, referenceNumber, req.authUser!.id);

      checkAndTriggerLowStockAlert(productId);
      logAudit(
        req.authUser!.id,
        req.authUser!.email,
        'STOCK_ADJUST',
        'products',
        productId,
        `${type}: ${prevStock} -> ${nextStock} (${reason})`,
      );
      return db.prepare(`SELECT * FROM products WHERE id = ?`).get(productId);
    });

    res.json({ product: updatedProduct });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'PRODUCT_NOT_FOUND') {
        res.status(404).json({ error: 'Product not found' });
        return;
      }
      if (err.message.startsWith('NEGATIVE_STOCK:')) {
        const avail = err.message.split(':')[1];
        res.status(400).json({
          error: `Insufficient stock (Available: ${avail}). Negative inventory override is disabled for this product.`,
        });
        return;
      }
    }
    res.status(500).json({ error: 'Failed to update stock' });
  }
});

// --- SUPPLIERS & PURCHASES ---
const supplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  company_name: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(25),
  email: z.string().trim().email().or(z.literal('')).optional().default(''),
  gstin: z.string().trim().max(20).optional().default(''),
  address: z.string().trim().max(400).optional().default(''),
  contact_person: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1500).optional().default(''),
});

router.get('/suppliers', requirePermission('suppliers.manage'), (_req, res) => {
  const suppliers = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM purchase_orders po WHERE po.supplier_id = s.id) as po_count,
              COALESCE((SELECT SUM(po.total_amount - po.paid_amount) FROM purchase_orders po WHERE po.supplier_id = s.id AND po.status != 'Closed'), 0) as payable_balance
       FROM suppliers s WHERE s.is_archived = 0 ORDER BY s.id DESC`,
    )
    .all();
  res.json({ suppliers });
});

router.post('/suppliers', requirePermission('suppliers.manage'), (req: AuthRequest, res) => {
  const parsed = supplierSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid supplier details' });
    return;
  }
  const d = parsed.data;
  const code = nextSequentialCode('DE-SUP-', 'suppliers', 'supplier_code');
  const info = db
    .prepare(
      `INSERT INTO suppliers (supplier_code, name, company_name, phone, email, gstin, address, contact_person, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(code, d.name, d.company_name, d.phone, d.email, d.gstin.toUpperCase(), d.address, d.contact_person, d.notes);
  logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_SUPPLIER', 'suppliers', Number(info.lastInsertRowid), d.company_name);
  res.status(201).json({ supplier: db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(Number(info.lastInsertRowid)) });
});

router.patch('/suppliers/:id', requirePermission('suppliers.manage'), (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const existing = db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Supplier not found' });
    return;
  }
  const parsed = supplierSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid supplier update' });
    return;
  }
  const d = parsed.data;
  db.prepare(
    `UPDATE suppliers SET name = ?, company_name = ?, phone = ?, email = ?, gstin = ?, address = ?, contact_person = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(
    d.name ?? existing['name'],
    d.company_name ?? existing['company_name'],
    d.phone ?? existing['phone'],
    d.email ?? existing['email'],
    (d.gstin ?? String(existing['gstin'] ?? '')).toUpperCase(),
    d.address ?? existing['address'],
    d.contact_person ?? existing['contact_person'],
    d.notes ?? existing['notes'],
    id,
  );
  res.json({ supplier: db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(id) });
});

router.get('/suppliers/:id', requirePermission('suppliers.manage'), (req, res) => {
  const id = Number(req.params['id']);
  const supplier = db.prepare(`SELECT * FROM suppliers WHERE id = ?`).get(id);
  if (!supplier) {
    res.status(404).json({ error: 'Supplier not found' });
    return;
  }
  const orders = db.prepare(`SELECT * FROM purchase_orders WHERE supplier_id = ? ORDER BY id DESC`).all(id);
  const payments = db.prepare(`SELECT * FROM supplier_payments WHERE supplier_id = ? ORDER BY id DESC`).all(id);
  res.json({ supplier, orders, payments });
});

router.get('/purchases', requirePermission('suppliers.manage'), (_req, res) => {
  const purchases = db
    .prepare(
      `SELECT po.*, s.company_name as supplier_name, s.supplier_code
       FROM purchase_orders po
       INNER JOIN suppliers s ON po.supplier_id = s.id
       ORDER BY po.id DESC`,
    )
    .all() as Array<Record<string, unknown>>;
  const items = db.prepare(`SELECT * FROM purchase_order_items`).all() as Array<Record<string, unknown>>;
  const itemMap = new Map<number, Array<Record<string, unknown>>>();
  for (const it of items) {
    const pid = Number(it['purchase_order_id']);
    const arr = itemMap.get(pid) ?? [];
    arr.push(it);
    itemMap.set(pid, arr);
  }
  res.json({
    purchases: purchases.map((p) => ({ ...p, items: itemMap.get(Number(p['id'])) ?? [] })),
  });
});

router.post('/purchases', requirePermission('suppliers.manage'), (req: AuthRequest, res) => {
  const supplierId = Number(req.body?.supplier_id);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!supplierId || !items.length) {
    res.status(400).json({ error: 'Supplier and at least one purchase item are required' });
    return;
  }

  const po = withTransaction(() => {
    const poPrefixRow = db.prepare(`SELECT value FROM business_settings WHERE key = 'po_prefix'`).get() as { value: string } | undefined;
    const prefix = poPrefixRow?.value || 'DE-PO-';
    const poNumber = nextSequentialCode(prefix, 'purchase_orders', 'po_number');

    let subtotal = 0;
    let taxAmount = 0;
    const preparedItems = items.map((it: Record<string, unknown>) => {
      const prod = db.prepare(`SELECT id, name FROM products WHERE id = ?`).get(Number(it['product_id'])) as {
        id: number;
        name: string;
      };
      const qty = Math.max(1, Math.trunc(Number(it['quantity_ordered'] ?? 1)));
      const cost = Math.max(0, Number(it['unit_cost'] ?? 0));
      const gst = Math.max(0, Number(it['gst_rate'] ?? 0));
      const lineBase = qty * cost;
      const lineTax = (lineBase * gst) / 100;
      subtotal += lineBase;
      taxAmount += lineTax;
      return {
        product_id: prod.id,
        product_name: prod.name,
        quantity_ordered: qty,
        unit_cost: cost,
        gst_rate: gst,
        line_total: Number((lineBase + lineTax).toFixed(2)),
      };
    });

    const totalAmount = Number((subtotal + taxAmount).toFixed(2));
    const info = db
      .prepare(
        `INSERT INTO purchase_orders (po_number, supplier_id, status, supplier_invoice_no, order_date, expected_date, subtotal, tax_amount, total_amount, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        poNumber,
        supplierId,
        String(req.body?.status ?? 'Ordered'),
        String(req.body?.supplier_invoice_no ?? ''),
        String(req.body?.order_date ?? new Date().toISOString().slice(0, 10)),
        String(req.body?.expected_date ?? ''),
        Number(subtotal.toFixed(2)),
        Number(taxAmount.toFixed(2)),
        totalAmount,
        String(req.body?.notes ?? ''),
        req.authUser!.id,
      );
    const poId = Number(info.lastInsertRowid);
    const insItem = db.prepare(
      `INSERT INTO purchase_order_items (purchase_order_id, product_id, product_name, quantity_ordered, quantity_received, unit_cost, gst_rate, line_total)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
    );
    for (const pi of preparedItems) {
      insItem.run(poId, pi.product_id, pi.product_name, pi.quantity_ordered, pi.unit_cost, pi.gst_rate, pi.line_total);
    }
    logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_PURCHASE_ORDER', 'purchase_orders', poId, poNumber);
    return db.prepare(`SELECT * FROM purchase_orders WHERE id = ?`).get(poId);
  });

  res.status(201).json({ purchase: po });
});

router.post('/purchases/:id/receive', requirePermission('purchases.receive'), (req: AuthRequest, res) => {
  const poId = Number(req.params['id']);
  const receipts = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!receipts.length) {
    res.status(400).json({ error: 'Specify quantities received' });
    return;
  }

  try {
    const result = withTransaction(() => {
      const po = db.prepare(`SELECT * FROM purchase_orders WHERE id = ?`).get(poId) as Record<string, unknown> | undefined;
      if (!po) throw new Error('PO_NOT_FOUND');

      for (const rec of receipts) {
        const itemId = Number(rec.item_id);
        const receiveNow = Math.max(0, Math.trunc(Number(rec.receive_qty ?? 0)));
        if (receiveNow <= 0) continue;

        const item = db
          .prepare(`SELECT * FROM purchase_order_items WHERE id = ? AND purchase_order_id = ?`)
          .get(itemId, poId) as Record<string, unknown> | undefined;
        if (!item) continue;

        const remaining = Number(item['quantity_ordered']) - Number(item['quantity_received']);
        const actualReceive = Math.min(receiveNow, Math.max(0, remaining));
        if (actualReceive <= 0) continue;

        const newReceived = Number(item['quantity_received']) + actualReceive;
        db.prepare(`UPDATE purchase_order_items SET quantity_received = ? WHERE id = ?`).run(newReceived, itemId);

        const prod = db
          .prepare(`SELECT current_stock FROM products WHERE id = ?`)
          .get(Number(item['product_id'])) as { current_stock: number };
        const prevStock = prod.current_stock;
        const updatedStock = prevStock + actualReceive;
        db.prepare(`UPDATE products SET current_stock = ?, purchase_price = CASE WHEN purchase_price = 0 THEN ? ELSE purchase_price END, updated_at = datetime('now') WHERE id = ?`).run(
          updatedStock,
          Number(item['unit_cost']),
          Number(item['product_id']),
        );

        db.prepare(
          `INSERT INTO stock_movements (product_id, transaction_type, quantity, previous_stock, updated_stock, reason, reference_type, reference_id, reference_number, user_id)
           VALUES (?, 'Stock In', ?, ?, ?, 'Purchase Order Received', 'purchase_order', ?, ?, ?)`,
        ).run(
          Number(item['product_id']),
          actualReceive,
          prevStock,
          updatedStock,
          poId,
          String(po['po_number']),
          req.authUser!.id,
        );
      }

      const allItems = db
        .prepare(`SELECT quantity_ordered, quantity_received FROM purchase_order_items WHERE purchase_order_id = ?`)
        .all(poId) as Array<{ quantity_ordered: number; quantity_received: number }>;
      const allDone = allItems.every((x) => x.quantity_received >= x.quantity_ordered);
      const anyReceived = allItems.some((x) => x.quantity_received > 0);
      const nextStatus = allDone ? 'Received' : anyReceived ? 'Partially Received' : String(po['status']);

      db.prepare(`UPDATE purchase_orders SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStatus, poId);
      logAudit(req.authUser!.id, req.authUser!.email, 'RECEIVE_PURCHASE', 'purchase_orders', poId, `Status: ${nextStatus}`);
      return db.prepare(`SELECT * FROM purchase_orders WHERE id = ?`).get(poId);
    });
    res.json({ purchase: result });
  } catch (err) {
    if (err instanceof Error && err.message === 'PO_NOT_FOUND') {
      res.status(404).json({ error: 'Purchase order not found' });
      return;
    }
    res.status(500).json({ error: 'Failed to receive purchase items' });
  }
});

router.post('/purchases/:id/pay', requirePermission('suppliers.manage'), (req: AuthRequest, res) => {
  const poId = Number(req.params['id']);
  const amount = Number(req.body?.amount ?? 0);
  if (amount <= 0) {
    res.status(400).json({ error: 'Payment amount must be greater than zero' });
    return;
  }
  const po = db.prepare(`SELECT * FROM purchase_orders WHERE id = ?`).get(poId) as Record<string, unknown> | undefined;
  if (!po) {
    res.status(404).json({ error: 'Purchase order not found' });
    return;
  }
  withTransaction(() => {
    db.prepare(
      `INSERT INTO supplier_payments (supplier_id, purchase_order_id, amount, payment_method, reference_no, payment_date, notes, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      Number(po['supplier_id']),
      poId,
      amount,
      String(req.body?.payment_method ?? 'Bank Transfer'),
      String(req.body?.reference_no ?? ''),
      String(req.body?.payment_date ?? new Date().toISOString().slice(0, 10)),
      String(req.body?.notes ?? ''),
      req.authUser!.id,
    );
    const totalPaidRow = db
      .prepare(`SELECT COALESCE(SUM(amount), 0) as paid FROM supplier_payments WHERE purchase_order_id = ?`)
      .get(poId) as { paid: number };
    const nextStatus =
      totalPaidRow.paid >= Number(po['total_amount']) && po['status'] === 'Received' ? 'Closed' : String(po['status']);
    db.prepare(`UPDATE purchase_orders SET paid_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      totalPaidRow.paid,
      nextStatus,
      poId,
    );
    logAudit(req.authUser!.id, req.authUser!.email, 'SUPPLIER_PAYMENT', 'purchase_orders', poId, `Paid ₹${amount}`);
  });
  res.json({ success: true });
});

export default router;
