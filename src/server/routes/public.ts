import { Router } from 'express';
import { z } from 'zod';
import { createNotification, db, nextSequentialCode, withTransaction } from '../db.ts';
import { rateLimit } from '../auth.ts';

const router = Router();

function getSettingsMap(table: 'business_settings' | 'website_settings'): Record<string, unknown> {
  const rows = db.prepare(`SELECT key, value FROM ${table}`).all() as Array<{ key: string; value: string }>;
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      if (r.value.startsWith('{') || r.value.startsWith('[')) {
        out[r.key] = JSON.parse(r.value);
      } else {
        out[r.key] = r.value;
      }
    } catch {
      out[r.key] = r.value;
    }
  }
  return out;
}

router.get('/bootstrap', (_req, res) => {
  try {
    const biz = getSettingsMap('business_settings');
    const web = getSettingsMap('website_settings');

    // Never expose internal banking/GST setup fields unnecessarily on public bootstrap except company identity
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

    const categories = db
      .prepare(
        `SELECT id, name, slug, description, image_url, sort_order FROM product_categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC`,
      )
      .all();

    const featuredProducts = db
      .prepare(
        `SELECT p.id, p.product_code, p.name, p.sku, p.category_id, c.name as category_name, c.slug as category_slug,
                p.manufacturer, p.description, p.specifications, p.unit, p.min_stock_level, p.current_stock, p.is_featured
         FROM products p
         LEFT JOIN product_categories c ON p.category_id = c.id
         WHERE p.visibility = 'Published'
         ORDER BY p.is_featured DESC, p.id DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    const images = db
      .prepare(`SELECT id, product_id, image_url, is_primary FROM product_images ORDER BY is_primary DESC, sort_order ASC`)
      .all() as Array<{ id: number; product_id: number; image_url: string; is_primary: number }>;

    const imageMap = new Map<number, string[]>();
    for (const img of images) {
      const arr = imageMap.get(img.product_id) ?? [];
      arr.push(img.image_url);
      imageMap.set(img.product_id, arr);
    }

    const sanitizedProducts = featuredProducts.map((p) => {
      const stock = Number(p['current_stock'] ?? 0);
      const minStock = Number(p['min_stock_level'] ?? 0);
      const availability = stock <= 0 ? 'Out of Stock' : stock <= minStock ? 'Limited Stock' : 'In Stock';
      return {
        id: p['id'],
        product_code: p['product_code'],
        name: p['name'],
        sku: p['sku'],
        category_id: p['category_id'],
        category_name: p['category_name'],
        category_slug: p['category_slug'],
        manufacturer: p['manufacturer'],
        description: p['description'],
        specifications: p['specifications'],
        unit: p['unit'],
        availability,
        is_featured: Boolean(p['is_featured']),
        images: imageMap.get(Number(p['id'])) ?? [],
      };
    });

    res.json({
      business: publicBusiness,
      website: web,
      categories,
      products: sanitizedProducts,
    });
  } catch (err) {
    console.error('Public bootstrap failed:', err);
    res.status(500).json({ error: 'Unable to load website content' });
  }
});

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
  website_hp: z.string().max(0, 'Invalid submission').optional(), // Honeypot spam protection
});

router.post('/enquiries', rateLimit('public-enquiry', 15, 10 * 60 * 1000), (req, res) => {
  try {
    const parsed = enquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid enquiry details' });
      return;
    }
    const data = parsed.data;
    const result = withTransaction(() => {
      const leadCode = nextSequentialCode('DE-LD-', 'leads', 'lead_code');
      const insertLead = db.prepare(`
        INSERT INTO leads (
          lead_code, customer_name, organization_name, phone, email, location,
          interested_products, quantity_required, message, source, status, priority
        ) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, 'Website Enquiry', 'New Lead', 'High')
      `);
      const info = insertLead.run(
        leadCode,
        data.full_name,
        data.organization ?? '',
        data.phone,
        data.email ?? '',
        data.product_requirements,
        data.quantity_required ?? '',
        data.message ?? '',
      );
      const leadId = Number(info.lastInsertRowid);

      db.prepare(`INSERT INTO lead_activities (lead_id, action, details) VALUES (?, ?, ?)`).run(
        leadId,
        'Enquiry Received',
        `Website quotation request submitted for: ${data.product_requirements}${data.quantity_required ? ` (Qty: ${data.quantity_required})` : ''}`,
      );

      createNotification(
        'enquiry',
        `New Enquiry ${leadCode}`,
        `${data.full_name}${data.organization ? ` (${data.organization})` : ''} requested a quote for ${data.product_requirements}.`,
        'leads',
        leadId,
      );

      const created = db
        .prepare(`SELECT id, lead_code, created_at FROM leads WHERE id = ?`)
        .get(leadId) as { id: number; lead_code: string; created_at: string };
      return created;
    });

    res.status(201).json({
      success: true,
      enquiryId: result.lead_code,
      createdAt: result.created_at,
      message: 'Your quotation enquiry has been received by DECCAN ENTERPRISES.',
    });
  } catch (err) {
    console.error('Enquiry creation failed:', err);
    res.status(500).json({ error: 'Unable to submit enquiry right now. Please call +91 91753 59798.' });
  }
});

export default router;
