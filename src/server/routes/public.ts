import { Router } from 'express';
import { z } from 'zod';
import {
  createNotification,
  findDocs,
  insertDoc,
  nextSequentialCode,
  nowIso,
  withStoreTransaction,
} from '../store.ts';
import { asyncHandler, rateLimit } from '../auth.ts';

const router = Router();

async function getSettingsMap(colName: 'business_settings' | 'website_settings'): Promise<Record<string, unknown>> {
  const rows = await findDocs(colName);
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    const key = String(r['key'] ?? '');
    const raw = String(r['value'] ?? '');
    try {
      if (raw.startsWith('{') || raw.startsWith('[')) {
        out[key] = JSON.parse(raw);
      } else {
        out[key] = raw;
      }
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

router.get(
  '/bootstrap',
  asyncHandler(async (_req, res) => {
    const [biz, web, categories, rawProducts, images] = await Promise.all([
      getSettingsMap('business_settings'),
      getSettingsMap('website_settings'),
      findDocs('product_categories', { is_active: 1 }, { sort: { sort_order: 1, name: 1 } }),
      findDocs('products', { visibility: 'Published' }, { sort: { is_featured: -1, id: -1 } }),
      findDocs('product_images', {}, { sort: { is_primary: -1, sort_order: 1 } }),
    ]);

    const publicBusiness = {
      company_name: biz['company_name'] ?? 'DECCAN ENTERPRISES',
      marathi_name: biz['marathi_name'] ?? 'डेक्कन एंटरप्राइजेज',
      business_type: biz['business_type'] ?? 'Surgical Products Wholesaler',
      tagline: biz['tagline'] ?? 'Delivering Quality Healthcare Products with Trust.',
      phone: biz['phone'] ?? '+91 91753 59798',
      whatsapp: biz['whatsapp'] ?? '919175359798',
      email: biz['email'] ?? 'deccanenterprises.in@gmail.com',
      address: biz['address'] ?? '',
      logo_url: biz['logo_url'] ?? '',
    };

    const catMap = new Map<number, { name: string; slug: string }>();
    for (const c of categories) {
      catMap.set(Number(c['id']), {
        name: String(c['name'] ?? ''),
        slug: String(c['slug'] ?? ''),
      });
    }

    const imageMap = new Map<number, string[]>();
    for (const img of images) {
      const pid = Number(img['product_id']);
      const arr = imageMap.get(pid) ?? [];
      arr.push(String(img['image_url'] ?? ''));
      imageMap.set(pid, arr);
    }

    const sanitizedCategories = categories.map((c) => ({
      id: c['id'],
      name: c['name'],
      slug: c['slug'],
      description: c['description'],
      image_url: c['image_url'],
      sort_order: c['sort_order'],
    }));

    const sanitizedProducts = rawProducts.map((p) => {
      const stock = Number(p['current_stock'] ?? 0);
      const minStock = Number(p['min_stock_level'] ?? 0);
      const availability = stock <= 0 ? 'Out of Stock' : stock <= minStock ? 'Limited Stock' : 'In Stock';
      const catId = p['category_id'] ? Number(p['category_id']) : null;
      const cat = catId ? catMap.get(catId) : undefined;
      return {
        id: p['id'],
        product_code: p['product_code'],
        name: p['name'],
        sku: p['sku'],
        category_id: p['category_id'],
        category_name: cat?.name ?? null,
        category_slug: cat?.slug ?? null,
        manufacturer: p['manufacturer'] ?? '',
        description: p['description'] ?? '',
        specifications: p['specifications'] ?? '',
        unit: p['unit'] ?? 'Unit',
        availability,
        is_featured: Boolean(p['is_featured']),
        images: imageMap.get(Number(p['id'])) ?? [],
      };
    });

    res.json({
      business: publicBusiness,
      website: web,
      categories: sanitizedCategories,
      products: sanitizedProducts,
    });
  }),
);

const enquirySchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').max(120),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d\s()-]{7,20}$/, 'Enter a valid phone number'),
  email: z.string().trim().email('Enter a valid email address').or(z.literal('')).optional(),
  organization: z.string().trim().max(160).optional(),
  product_requirements: z.string().trim().min(2, 'Please specify product requirements').max(500),
  quantity_required: z.string().trim().max(100).optional(),
  message: z.string().trim().max(1500).optional(),
  website_hp: z.string().max(0, 'Invalid submission').optional(),
});

router.post(
  '/enquiries',
  rateLimit('public-enquiry', 15, 10 * 60 * 1000),
  asyncHandler(async (req, res) => {
    const parsed = enquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid enquiry details' });
      return;
    }
    const data = parsed.data;
    const result = await withStoreTransaction(async () => {
      const leadCode = await nextSequentialCode('DE-LD-', 'leads');
      const createdAt = nowIso();
      const lead = await insertDoc('leads', {
        lead_code: leadCode,
        customer_name: data.full_name,
        organization_name: data.organization ?? '',
        phone: data.phone,
        email: data.email ?? '',
        location: '',
        interested_products: data.product_requirements,
        quantity_required: data.quantity_required ?? '',
        message: data.message ?? '',
        source: 'Website Enquiry',
        status: 'New Lead',
        priority: 'High',
        assigned_user_id: null,
        follow_up_date: null,
        notes: '',
        converted_customer_id: null,
        created_at: createdAt,
        updated_at: createdAt,
      });
      const leadId = Number(lead['id']);

      await insertDoc('lead_activities', {
        lead_id: leadId,
        user_id: null,
        action: 'Enquiry Received',
        details: `Website quotation request submitted for: ${data.product_requirements}${data.quantity_required ? ` (Qty: ${data.quantity_required})` : ''}`,
        created_at: createdAt,
      });

      await createNotification(
        'enquiry',
        `New Enquiry ${leadCode}`,
        `${data.full_name}${data.organization ? ` (${data.organization})` : ''} requested a quote for ${data.product_requirements}.`,
        'leads',
        leadId,
      );

      return { id: leadId, lead_code: leadCode, created_at: createdAt };
    });

    res.status(201).json({
      success: true,
      enquiryId: result.lead_code,
      createdAt: result.created_at,
      message: 'Your quotation enquiry has been received by DECCAN ENTERPRISES.',
    });
  }),
);

export default router;
