import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  createNotification,
  deleteManyDocs,
  deleteOneDoc,
  escapeRegex,
  findDocs,
  findOneDoc,
  insertDoc,
  logAudit,
  nextSequentialCode,
  nowIso,
  saveUploadedFile,
  todayDate,
  updateManyDocs,
  updateOneDoc,
  withStoreTransaction,
} from '../store.ts';
import { type AuthRequest, asyncHandler, requireAuth, requirePermission } from '../auth.ts';

const router = Router();
router.use(requireAuth);

export async function checkAndTriggerLowStockAlert(productId: number): Promise<void> {
  const prod = await findOneDoc('products', { id: productId });
  if (!prod) return;

  const currentStock = Number(prod['current_stock'] ?? 0);
  const minStock = Number(prod['min_stock_level'] ?? 0);
  const name = String(prod['name'] ?? '');
  const sku = String(prod['sku'] ?? '');

  if (currentStock <= 0) {
    await createNotification(
      'out_of_stock',
      `Out of Stock: ${name}`,
      `${sku} has reached 0 stock. Immediate purchase order recommended.`,
      'inventory',
      productId,
    );
    const existingTask = await findOneDoc('tasks', {
      title: new RegExp(`^Restock ${sku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
      status: { $ne: 'Completed' },
    });
    if (!existingTask) {
      const dueDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
      await insertDoc('tasks', {
        title: `Restock ${sku} (${name})`,
        description: `Auto-generated purchase task because stock hit ${currentStock}.`,
        priority: 'Urgent',
        status: 'Pending',
        due_date: dueDate,
        reminder_at: '',
        assigned_user_id: null,
        lead_id: null,
        customer_id: null,
        order_id: null,
        notes: '',
        created_by: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      });
    }
  } else if (currentStock <= minStock) {
    await createNotification(
      'low_stock',
      `Low Stock Alert: ${name}`,
      `${sku} is at ${currentStock} units (Minimum: ${minStock}).`,
      'inventory',
      productId,
    );
  }
}

// --- IMAGE UPLOAD (Stored in MongoDB Atlas GridFS when configured, with local fallback) ---
router.post(
  '/upload-image',
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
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
    const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    await saveUploadedFile(filename, mimeType, buffer);
    await logAudit(req.authUser!.id, req.authUser!.email, 'UPLOAD_IMAGE', 'uploads', filename, `${buffer.length} bytes`);
    res.status(201).json({ url: `/uploads/${filename}` });
  }),
);

// --- CATEGORIES ---
router.get(
  '/categories',
  requirePermission('products.manage'),
  asyncHandler(async (_req, res) => {
    const [rawCats, products] = await Promise.all([
      findDocs('product_categories', {}, { sort: { sort_order: 1, name: 1 } }),
      findDocs('products'),
    ]);
    const counts = new Map<number, number>();
    for (const p of products) {
      if (String(p['visibility']) === 'Archived' || !p['category_id']) continue;
      const cid = Number(p['category_id']);
      counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }
    const categories = rawCats.map((pc) => ({
      ...pc,
      product_count: counts.get(Number(pc['id'])) ?? 0,
    }));
    res.json({ categories });
  }),
);

router.post(
  '/categories',
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required' });
      return;
    }
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const dup = await findOneDoc('product_categories', {
      $or: [{ slug }, { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }],
    });
    if (dup) {
      res.status(409).json({ error: 'Category already exists' });
      return;
    }
    const category = await insertDoc('product_categories', {
      name,
      slug,
      description: String(req.body?.description ?? ''),
      image_url: String(req.body?.image_url ?? ''),
      sort_order: Number(req.body?.sort_order ?? 0),
      is_active: 1,
      created_at: nowIso(),
    });
    await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_CATEGORY', 'product_categories', Number(category['id']), name);
    res.status(201).json({ category });
  }),
);

router.patch(
  '/categories/:id',
  requirePermission('products.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    const existing = await findOneDoc('product_categories', { id });
    if (!existing) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    await updateOneDoc(
      'product_categories',
      { id },
      {
        name: req.body?.name !== undefined ? String(req.body.name) : existing['name'],
        description: req.body?.description !== undefined ? String(req.body.description) : existing['description'],
        image_url: req.body?.image_url !== undefined ? String(req.body.image_url) : existing['image_url'],
        sort_order: req.body?.sort_order !== undefined ? Number(req.body.sort_order) : existing['sort_order'],
        is_active: req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing['is_active'],
      },
    );
    res.json({ category: await findOneDoc('product_categories', { id }) });
  }),
);

router.delete(
  '/categories/:id',
  requirePermission('products.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    await updateManyDocs('products', { category_id: id }, { category_id: null });
    await deleteOneDoc('product_categories', { id });
    res.json({ success: true });
  }),
);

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

router.get(
  '/products',
  requirePermission('products.manage'),
  asyncHandler(async (req, res) => {
    const search = String(req.query['search'] ?? '').trim();
    const categoryId = req.query['category_id'] ? Number(req.query['category_id']) : null;
    const visibility = String(req.query['visibility'] ?? '').trim();

    const filter: Record<string, unknown> = {};
    if (categoryId) filter['category_id'] = categoryId;
    if (visibility) filter['visibility'] = visibility;
    if (search) {
      const rx = escapeRegex(search);
      filter['$or'] = [
        { name: rx },
        { sku: rx },
        { product_code: rx },
        { manufacturer: rx },
        { hsn_code: rx },
      ];
    }

    const [rows, categories, imgs] = await Promise.all([
      findDocs('products', filter, { sort: { id: -1 } }),
      findDocs('product_categories'),
      findDocs('product_images', {}, { sort: { is_primary: -1, sort_order: 1 } }),
    ]);

    const catMap = new Map(categories.map((c) => [Number(c['id']), String(c['name'] ?? '')]));
    const imgMap = new Map<number, string[]>();
    for (const img of imgs) {
      const pid = Number(img['product_id']);
      const arr = imgMap.get(pid) ?? [];
      arr.push(String(img['image_url'] ?? ''));
      imgMap.set(pid, arr);
    }

    const products = rows.map((r) => ({
      ...r,
      category_name: r['category_id'] ? catMap.get(Number(r['category_id'])) ?? null : null,
      is_featured: Boolean(r['is_featured']),
      allow_negative_override: Boolean(r['allow_negative_override']),
      images: imgMap.get(Number(r['id'])) ?? [],
    }));

    res.json({ products });
  }),
);

router.post(
  '/products',
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid product details' });
      return;
    }
    const d = parsed.data;
    const dup = await findOneDoc('products', {
      sku: new RegExp(`^${d.sku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    if (dup) {
      res.status(409).json({ error: `SKU "${d.sku}" already exists` });
      return;
    }

    const product = await withStoreTransaction(async () => {
      const code = await nextSequentialCode('DE-PRD-', 'products');
      const now = nowIso();
      const created = await insertDoc('products', {
        product_code: code,
        name: d.name,
        sku: d.sku,
        barcode: d.barcode,
        category_id: d.category_id ?? null,
        manufacturer: d.manufacturer,
        description: d.description,
        specifications: d.specifications,
        purchase_price: d.purchase_price,
        selling_price: d.selling_price,
        wholesale_price: d.wholesale_price,
        gst_rate: d.gst_rate,
        hsn_code: d.hsn_code,
        unit: d.unit,
        min_stock_level: d.min_stock_level,
        current_stock: d.current_stock,
        allow_negative_override: d.allow_negative_override ? 1 : 0,
        visibility: d.visibility,
        is_featured: d.is_featured ? 1 : 0,
        created_at: now,
        updated_at: now,
      });
      const id = Number(created['id']);
      if (d.images?.length) {
        for (let idx = 0; idx < d.images.length; idx++) {
          await insertDoc('product_images', {
            product_id: id,
            image_url: d.images[idx],
            is_primary: idx === 0 ? 1 : 0,
            sort_order: idx,
          });
        }
      }
      if (d.current_stock > 0) {
        await insertDoc('stock_movements', {
          product_id: id,
          transaction_type: 'Stock In',
          quantity: d.current_stock,
          previous_stock: 0,
          updated_stock: d.current_stock,
          reason: 'Opening Stock',
          reference_type: 'product',
          reference_id: id,
          reference_number: code,
          user_id: req.authUser!.id,
          created_at: now,
        });
      }
      await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_PRODUCT', 'products', id, `${code} · ${d.name}`);
      return created;
    });

    res.status(201).json({ product });
  }),
);

router.patch(
  '/products/:id',
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const existing = await findOneDoc('products', { id });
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
    await withStoreTransaction(async () => {
      await updateOneDoc(
        'products',
        { id },
        {
          name: d.name ?? existing['name'],
          sku: d.sku ?? existing['sku'],
          barcode: d.barcode ?? existing['barcode'],
          category_id: d.category_id !== undefined ? d.category_id : existing['category_id'],
          manufacturer: d.manufacturer ?? existing['manufacturer'],
          description: d.description ?? existing['description'],
          specifications: d.specifications ?? existing['specifications'],
          purchase_price: d.purchase_price ?? existing['purchase_price'],
          selling_price: d.selling_price ?? existing['selling_price'],
          wholesale_price: d.wholesale_price ?? existing['wholesale_price'],
          gst_rate: d.gst_rate ?? existing['gst_rate'],
          hsn_code: d.hsn_code ?? existing['hsn_code'],
          unit: d.unit ?? existing['unit'],
          min_stock_level: d.min_stock_level ?? existing['min_stock_level'],
          allow_negative_override:
            d.allow_negative_override !== undefined
              ? d.allow_negative_override
                ? 1
                : 0
              : existing['allow_negative_override'],
          visibility: d.visibility ?? existing['visibility'],
          is_featured: d.is_featured !== undefined ? (d.is_featured ? 1 : 0) : existing['is_featured'],
          updated_at: nowIso(),
        },
      );

      if (d.images) {
        await deleteManyDocs('product_images', { product_id: id });
        for (let idx = 0; idx < d.images.length; idx++) {
          await insertDoc('product_images', {
            product_id: id,
            image_url: d.images[idx],
            is_primary: idx === 0 ? 1 : 0,
            sort_order: idx,
          });
        }
      }
      await logAudit(req.authUser!.id, req.authUser!.email, 'UPDATE_PRODUCT', 'products', id, String(d.name ?? existing['name']));
    });
    res.json({ product: await findOneDoc('products', { id }) });
  }),
);

router.post(
  '/products/:id/duplicate',
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const src = await findOneDoc('products', { id });
    if (!src) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const code = await nextSequentialCode('DE-PRD-', 'products');
    const newSku = `${String(src['sku'])}-COPY-${Date.now().toString().slice(-4)}`;
    const now = nowIso();
    const created = await insertDoc('products', {
      product_code: code,
      name: `${String(src['name'])} (Copy)`,
      sku: newSku,
      barcode: '',
      category_id: src['category_id'] ?? null,
      manufacturer: src['manufacturer'] ?? '',
      description: src['description'] ?? '',
      specifications: src['specifications'] ?? '',
      purchase_price: src['purchase_price'] ?? 0,
      selling_price: src['selling_price'] ?? 0,
      wholesale_price: src['wholesale_price'] ?? 0,
      gst_rate: src['gst_rate'] ?? 12,
      hsn_code: src['hsn_code'] ?? '',
      unit: src['unit'] ?? 'Unit',
      min_stock_level: src['min_stock_level'] ?? 10,
      current_stock: 0,
      allow_negative_override: 0,
      visibility: 'Draft',
      is_featured: 0,
      created_at: now,
      updated_at: now,
    });
    const newId = Number(created['id']);
    const imgs = await findDocs('product_images', { product_id: id });
    for (const im of imgs) {
      await insertDoc('product_images', {
        product_id: newId,
        image_url: im['image_url'],
        is_primary: im['is_primary'],
        sort_order: im['sort_order'],
      });
    }
    await logAudit(req.authUser!.id, req.authUser!.email, 'DUPLICATE_PRODUCT', 'products', newId, `Duplicated from #${id}`);
    res.status(201).json({ product: created });
  }),
);

router.post(
  '/products/bulk-update',
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const ids: number[] = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
    const visibility = String(req.body?.visibility ?? '');
    if (!ids.length || !['Published', 'Draft', 'Archived'].includes(visibility)) {
      res.status(400).json({ error: 'Select products and a valid visibility status' });
      return;
    }
    await updateManyDocs('products', { id: { $in: ids } }, { visibility, updated_at: nowIso() });
    await logAudit(req.authUser!.id, req.authUser!.email, 'BULK_UPDATE_PRODUCTS', 'products', ids.join(','), `Set ${visibility}`);
    res.json({ updated: ids.length });
  }),
);

router.post(
  '/products/import',
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) {
      res.status(400).json({ error: 'No product rows provided' });
      return;
    }
    let imported = 0;
    let skipped = 0;
    await withStoreTransaction(async () => {
      const now = nowIso();
      for (const raw of rows) {
        const name = String(raw.name ?? '').trim();
        const sku = String(raw.sku ?? '').trim();
        if (!name || !sku) {
          skipped++;
          continue;
        }
        const dup = await findOneDoc('products', {
          sku: new RegExp(`^${sku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
        });
        if (dup) {
          skipped++;
          continue;
        }
        const code = await nextSequentialCode('DE-PRD-', 'products');
        await insertDoc('products', {
          product_code: code,
          name,
          sku,
          barcode: '',
          category_id: null,
          manufacturer: String(raw.manufacturer ?? ''),
          description: String(raw.description ?? ''),
          specifications: '',
          purchase_price: Number(raw.purchase_price ?? 0),
          selling_price: Number(raw.selling_price ?? 0),
          wholesale_price: Number(raw.wholesale_price ?? 0),
          gst_rate: Number(raw.gst_rate ?? 12),
          hsn_code: String(raw.hsn_code ?? ''),
          unit: String(raw.unit ?? 'Unit'),
          min_stock_level: Math.max(0, Number(raw.min_stock_level ?? 10)),
          current_stock: Math.max(0, Number(raw.current_stock ?? 0)),
          allow_negative_override: 0,
          visibility: 'Draft',
          is_featured: 0,
          created_at: now,
          updated_at: now,
        });
        imported++;
      }
    });
    await logAudit(req.authUser!.id, req.authUser!.email, 'IMPORT_PRODUCTS', 'products', '', `Imported ${imported}, skipped ${skipped}`);
    res.json({ imported, skipped });
  }),
);

// --- INVENTORY MANAGEMENT ---
router.get(
  '/inventory',
  requirePermission('inventory.manage'),
  asyncHandler(async (_req, res) => {
    const [rawProds, categories, rawMovements, users] = await Promise.all([
      findDocs('products', { visibility: { $ne: 'Archived' } }, { sort: { current_stock: 1, name: 1 } }),
      findDocs('product_categories'),
      findDocs('stock_movements', {}, { sort: { id: -1 }, limit: 200 }),
      findDocs('users'),
    ]);

    const catMap = new Map(categories.map((c) => [Number(c['id']), String(c['name'] ?? '')]));
    const allProds = await findDocs('products');
    const prodMap = new Map(allProds.map((p) => [Number(p['id']), p]));
    const userMap = new Map(users.map((u) => [Number(u['id']), String(u['full_name'] ?? '')]));

    const products = rawProds.map((p) => ({
      id: p['id'],
      product_code: p['product_code'],
      name: p['name'],
      sku: p['sku'],
      unit: p['unit'],
      current_stock: p['current_stock'],
      min_stock_level: p['min_stock_level'],
      purchase_price: p['purchase_price'],
      wholesale_price: p['wholesale_price'],
      selling_price: p['selling_price'],
      allow_negative_override: p['allow_negative_override'],
      visibility: p['visibility'],
      category_name: p['category_id'] ? catMap.get(Number(p['category_id'])) ?? null : null,
    }));

    const movements = rawMovements
      .map((sm) => {
        const prod = prodMap.get(Number(sm['product_id']));
        if (!prod) return null;
        return {
          ...sm,
          product_name: prod['name'],
          sku: prod['sku'],
          unit: prod['unit'],
          user_name: sm['user_id'] ? userMap.get(Number(sm['user_id'])) ?? null : null,
        };
      })
      .filter(Boolean);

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
  }),
);

router.post(
  '/inventory/adjust',
  requirePermission('inventory.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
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
      const updatedProduct = await withStoreTransaction(async () => {
        const prod = await findOneDoc('products', { id: productId });
        if (!prod) throw new Error('PRODUCT_NOT_FOUND');

        const prevStock = Number(prod['current_stock']);
        let delta = quantity;
        if (type === 'Stock Out') delta = -Math.abs(quantity);
        if (type === 'Stock In') delta = Math.abs(quantity);
        const nextStock = prevStock + delta;

        if (nextStock < 0 && !Number(prod['allow_negative_override'])) {
          throw new Error(`NEGATIVE_STOCK:${prevStock}`);
        }

        const now = nowIso();
        await updateOneDoc('products', { id: productId }, { current_stock: nextStock, updated_at: now });
        await insertDoc('stock_movements', {
          product_id: productId,
          transaction_type: type,
          quantity: delta,
          previous_stock: prevStock,
          updated_stock: nextStock,
          reason,
          reference_type: 'manual',
          reference_id: null,
          reference_number: referenceNumber,
          user_id: req.authUser!.id,
          created_at: now,
        });

        await checkAndTriggerLowStockAlert(productId);
        await logAudit(
          req.authUser!.id,
          req.authUser!.email,
          'STOCK_ADJUST',
          'products',
          productId,
          `${type}: ${prevStock} -> ${nextStock} (${reason})`,
        );
        return findOneDoc('products', { id: productId });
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
      throw err;
    }
  }),
);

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

router.get(
  '/suppliers',
  requirePermission('suppliers.manage'),
  asyncHandler(async (_req, res) => {
    const [rawSuppliers, purchaseOrders] = await Promise.all([
      findDocs('suppliers', { is_archived: 0 }, { sort: { id: -1 } }),
      findDocs('purchase_orders'),
    ]);
    const poStats = new Map<number, { count: number; payable: number }>();
    for (const po of purchaseOrders) {
      const sid = Number(po['supplier_id']);
      const cur = poStats.get(sid) ?? { count: 0, payable: 0 };
      cur.count += 1;
      if (String(po['status']) !== 'Closed') {
        cur.payable += Number(po['total_amount'] ?? 0) - Number(po['paid_amount'] ?? 0);
      }
      poStats.set(sid, cur);
    }
    const suppliers = rawSuppliers.map((s) => {
      const st = poStats.get(Number(s['id'])) ?? { count: 0, payable: 0 };
      return {
        ...s,
        po_count: st.count,
        payable_balance: st.payable,
      };
    });
    res.json({ suppliers });
  }),
);

router.post(
  '/suppliers',
  requirePermission('suppliers.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = supplierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid supplier details' });
      return;
    }
    const d = parsed.data;
    const code = await nextSequentialCode('DE-SUP-', 'suppliers');
    const now = nowIso();
    const supplier = await insertDoc('suppliers', {
      supplier_code: code,
      name: d.name,
      company_name: d.company_name,
      phone: d.phone,
      email: d.email,
      gstin: d.gstin.toUpperCase(),
      address: d.address,
      contact_person: d.contact_person,
      notes: d.notes,
      is_archived: 0,
      created_at: now,
      updated_at: now,
    });
    await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_SUPPLIER', 'suppliers', Number(supplier['id']), d.company_name);
    res.status(201).json({ supplier });
  }),
);

router.patch(
  '/suppliers/:id',
  requirePermission('suppliers.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    const existing = await findOneDoc('suppliers', { id });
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
    await updateOneDoc(
      'suppliers',
      { id },
      {
        name: d.name ?? existing['name'],
        company_name: d.company_name ?? existing['company_name'],
        phone: d.phone ?? existing['phone'],
        email: d.email ?? existing['email'],
        gstin: (d.gstin ?? String(existing['gstin'] ?? '')).toUpperCase(),
        address: d.address ?? existing['address'],
        contact_person: d.contact_person ?? existing['contact_person'],
        notes: d.notes ?? existing['notes'],
        updated_at: nowIso(),
      },
    );
    res.json({ supplier: await findOneDoc('suppliers', { id }) });
  }),
);

router.get(
  '/suppliers/:id',
  requirePermission('suppliers.manage'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params['id']);
    const supplier = await findOneDoc('suppliers', { id });
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }
    const [orders, payments] = await Promise.all([
      findDocs('purchase_orders', { supplier_id: id }, { sort: { id: -1 } }),
      findDocs('supplier_payments', { supplier_id: id }, { sort: { id: -1 } }),
    ]);
    res.json({ supplier, orders, payments });
  }),
);

router.get(
  '/purchases',
  requirePermission('suppliers.manage'),
  asyncHandler(async (_req, res) => {
    const [rawPurchases, suppliers, items] = await Promise.all([
      findDocs('purchase_orders', {}, { sort: { id: -1 } }),
      findDocs('suppliers'),
      findDocs('purchase_order_items'),
    ]);
    const supMap = new Map(suppliers.map((s) => [Number(s['id']), s]));
    const itemMap = new Map<number, Array<Record<string, unknown>>>();
    for (const it of items) {
      const pid = Number(it['purchase_order_id']);
      const arr = itemMap.get(pid) ?? [];
      arr.push(it);
      itemMap.set(pid, arr);
    }

    const purchases = rawPurchases
      .map((p) => {
        const sup = supMap.get(Number(p['supplier_id']));
        if (!sup) return null;
        return {
          ...p,
          supplier_name: sup['company_name'],
          supplier_code: sup['supplier_code'],
          items: itemMap.get(Number(p['id'])) ?? [],
        };
      })
      .filter(Boolean);

    res.json({ purchases });
  }),
);

router.post(
  '/purchases',
  requirePermission('suppliers.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const supplierId = Number(req.body?.supplier_id);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!supplierId || !items.length) {
      res.status(400).json({ error: 'Supplier and at least one purchase item are required' });
      return;
    }

    const po = await withStoreTransaction(async () => {
      const poPrefixRow = await findOneDoc('business_settings', { key: 'po_prefix' });
      const prefix = poPrefixRow?.['value'] ? String(poPrefixRow['value']) : 'DE-PO-';
      const poNumber = await nextSequentialCode(prefix, 'purchase_orders');

      let subtotal = 0;
      let taxAmount = 0;
      const preparedItems: Array<{
        product_id: number;
        product_name: string;
        quantity_ordered: number;
        unit_cost: number;
        gst_rate: number;
        line_total: number;
      }> = [];

      for (const it of items as Array<Record<string, unknown>>) {
        const prod = await findOneDoc('products', { id: Number(it['product_id']) });
        if (!prod) continue;
        const qty = Math.max(1, Math.trunc(Number(it['quantity_ordered'] ?? 1)));
        const cost = Math.max(0, Number(it['unit_cost'] ?? 0));
        const gst = Math.max(0, Number(it['gst_rate'] ?? 0));
        const lineBase = qty * cost;
        const lineTax = (lineBase * gst) / 100;
        subtotal += lineBase;
        taxAmount += lineTax;
        preparedItems.push({
          product_id: Number(prod['id']),
          product_name: String(prod['name']),
          quantity_ordered: qty,
          unit_cost: cost,
          gst_rate: gst,
          line_total: Number((lineBase + lineTax).toFixed(2)),
        });
      }

      const totalAmount = Number((subtotal + taxAmount).toFixed(2));
      const now = nowIso();
      const createdPo = await insertDoc('purchase_orders', {
        po_number: poNumber,
        supplier_id: supplierId,
        status: String(req.body?.status ?? 'Ordered'),
        supplier_invoice_no: String(req.body?.supplier_invoice_no ?? ''),
        order_date: String(req.body?.order_date ?? todayDate()),
        expected_date: String(req.body?.expected_date ?? ''),
        subtotal: Number(subtotal.toFixed(2)),
        tax_amount: Number(taxAmount.toFixed(2)),
        total_amount: totalAmount,
        paid_amount: 0,
        notes: String(req.body?.notes ?? ''),
        created_by: req.authUser!.id,
        created_at: now,
        updated_at: now,
      });
      const poId = Number(createdPo['id']);
      for (const pi of preparedItems) {
        await insertDoc('purchase_order_items', {
          purchase_order_id: poId,
          product_id: pi.product_id,
          product_name: pi.product_name,
          quantity_ordered: pi.quantity_ordered,
          quantity_received: 0,
          unit_cost: pi.unit_cost,
          gst_rate: pi.gst_rate,
          line_total: pi.line_total,
        });
      }
      await logAudit(req.authUser!.id, req.authUser!.email, 'CREATE_PURCHASE_ORDER', 'purchase_orders', poId, poNumber);
      return createdPo;
    });

    res.status(201).json({ purchase: po });
  }),
);

router.post(
  '/purchases/:id/receive',
  requirePermission('purchases.receive'),
  asyncHandler(async (req: AuthRequest, res) => {
    const poId = Number(req.params['id']);
    const receipts = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!receipts.length) {
      res.status(400).json({ error: 'Specify quantities received' });
      return;
    }

    try {
      const result = await withStoreTransaction(async () => {
        const po = await findOneDoc('purchase_orders', { id: poId });
        if (!po) throw new Error('PO_NOT_FOUND');

        const now = nowIso();
        for (const rec of receipts as Array<Record<string, unknown>>) {
          const itemId = Number(rec['item_id']);
          const receiveNow = Math.max(0, Math.trunc(Number(rec['receive_qty'] ?? 0)));
          if (receiveNow <= 0) continue;

          const item = await findOneDoc('purchase_order_items', { id: itemId, purchase_order_id: poId });
          if (!item) continue;

          const remaining = Number(item['quantity_ordered']) - Number(item['quantity_received']);
          const actualReceive = Math.min(receiveNow, Math.max(0, remaining));
          if (actualReceive <= 0) continue;

          const newReceived = Number(item['quantity_received']) + actualReceive;
          await updateOneDoc('purchase_order_items', { id: itemId }, { quantity_received: newReceived });

          const productId = Number(item['product_id']);
          const prod = await findOneDoc('products', { id: productId });
          if (!prod) continue;
          const prevStock = Number(prod['current_stock']);
          const updatedStock = prevStock + actualReceive;
          const nextCost = Number(prod['purchase_price']) === 0 ? Number(item['unit_cost']) : Number(prod['purchase_price']);

          await updateOneDoc(
            'products',
            { id: productId },
            { current_stock: updatedStock, purchase_price: nextCost, updated_at: now },
          );

          await insertDoc('stock_movements', {
            product_id: productId,
            transaction_type: 'Stock In',
            quantity: actualReceive,
            previous_stock: prevStock,
            updated_stock: updatedStock,
            reason: 'Purchase Order Received',
            reference_type: 'purchase_order',
            reference_id: poId,
            reference_number: String(po['po_number']),
            user_id: req.authUser!.id,
            created_at: now,
          });
        }

        const allItems = await findDocs('purchase_order_items', { purchase_order_id: poId });
        const allDone = allItems.every((x) => Number(x['quantity_received']) >= Number(x['quantity_ordered']));
        const anyReceived = allItems.some((x) => Number(x['quantity_received']) > 0);
        const nextStatus = allDone ? 'Received' : anyReceived ? 'Partially Received' : String(po['status']);

        await updateOneDoc('purchase_orders', { id: poId }, { status: nextStatus, updated_at: now });
        await logAudit(req.authUser!.id, req.authUser!.email, 'RECEIVE_PURCHASE', 'purchase_orders', poId, `Status: ${nextStatus}`);
        return findOneDoc('purchase_orders', { id: poId });
      });
      res.json({ purchase: result });
    } catch (err) {
      if (err instanceof Error && err.message === 'PO_NOT_FOUND') {
        res.status(404).json({ error: 'Purchase order not found' });
        return;
      }
      throw err;
    }
  }),
);

router.post(
  '/purchases/:id/pay',
  requirePermission('suppliers.manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const poId = Number(req.params['id']);
    const amount = Number(req.body?.amount ?? 0);
    if (amount <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than zero' });
      return;
    }
    const po = await findOneDoc('purchase_orders', { id: poId });
    if (!po) {
      res.status(404).json({ error: 'Purchase order not found' });
      return;
    }
    await withStoreTransaction(async () => {
      const now = nowIso();
      await insertDoc('supplier_payments', {
        supplier_id: Number(po['supplier_id']),
        purchase_order_id: poId,
        amount,
        payment_method: String(req.body?.payment_method ?? 'Bank Transfer'),
        reference_no: String(req.body?.reference_no ?? ''),
        payment_date: String(req.body?.payment_date ?? todayDate()),
        notes: String(req.body?.notes ?? ''),
        recorded_by: req.authUser!.id,
        created_at: now,
      });
      const poPayments = await findDocs('supplier_payments', { purchase_order_id: poId });
      const paid = poPayments.reduce((s, p) => s + Number(p['amount'] ?? 0), 0);
      const nextStatus = paid >= Number(po['total_amount']) && po['status'] === 'Received' ? 'Closed' : String(po['status']);
      await updateOneDoc('purchase_orders', { id: poId }, { paid_amount: paid, status: nextStatus, updated_at: now });
      await logAudit(req.authUser!.id, req.authUser!.email, 'SUPPLIER_PAYMENT', 'purchase_orders', poId, `Paid ₹${amount}`);
    });
    res.json({ success: true });
  }),
);

export default router;
