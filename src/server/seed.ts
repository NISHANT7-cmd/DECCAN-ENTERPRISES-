import { countDocs, insertDoc, nextSequentialCode, upsertDoc } from './store.ts';

export async function seedInitialData(): Promise<void> {
  // 1. Roles
  const roles = [
    ['owner', 'Owner', 'Full system access including staff management, financial reports, audit logs, and business settings.'],
    ['admin', 'Administrator', 'Authorized operational modules including customers, products, quotations, orders, and inventory.'],
    ['sales_staff', 'Sales Staff', 'Lead pipeline, customer management, quotations, sales orders, and follow-ups.'],
    ['inventory_staff', 'Inventory Staff', 'Product catalog details, stock levels, stock movements, and purchase order receiving.'],
  ];
  for (const [key, name, description] of roles) {
    await upsertDoc('roles', { key }, { key, name, description });
  }

  // 2. Granular Permissions
  const permissions = [
    ['dashboard.view', 'Overview', 'View owner analytical dashboard'],
    ['leads.manage', 'CRM', 'View, create, update, and convert leads'],
    ['customers.manage', 'CRM', 'View, create, edit, import/export, and archive customers'],
    ['followups.manage', 'CRM', 'Manage tasks, follow-ups, and communication logs'],
    ['products.manage', 'Catalogue', 'Create, edit, publish, and archive products & categories'],
    ['inventory.manage', 'Inventory', 'Adjust stock, view stock movements, and inventory valuation'],
    ['suppliers.manage', 'Inventory', 'Manage suppliers and purchase orders'],
    ['purchases.receive', 'Inventory', 'Receive stock from purchase orders'],
    ['quotations.manage', 'Sales', 'Create, edit, export PDF, and convert quotations'],
    ['orders.manage', 'Sales', 'Create, confirm, dispatch, and cancel sales orders'],
    ['invoices.manage', 'Sales', 'Generate and manage tax invoices'],
    ['payments.manage', 'Sales', 'Record customer payments and view ledgers'],
    ['reports.view', 'Analytics', 'View and export sales, financial, inventory, and CRM reports'],
    ['staff.manage', 'System', 'Create staff accounts and assign permissions'],
    ['audit.view', 'System', 'View security and operational audit logs'],
    ['settings.manage', 'System', 'Manage business profile, website content, and data exports'],
  ];
  for (const [key, module, description] of permissions) {
    await upsertDoc('permissions', { key }, { key, module, description });
  }

  const rolePermMap: Record<string, string[]> = {
    owner: permissions.map((p) => p[0]),
    admin: [
      'dashboard.view',
      'leads.manage',
      'customers.manage',
      'followups.manage',
      'products.manage',
      'inventory.manage',
      'suppliers.manage',
      'purchases.receive',
      'quotations.manage',
      'orders.manage',
      'invoices.manage',
      'payments.manage',
      'reports.view',
    ],
    sales_staff: [
      'dashboard.view',
      'leads.manage',
      'customers.manage',
      'followups.manage',
      'quotations.manage',
      'orders.manage',
    ],
    inventory_staff: [
      'dashboard.view',
      'products.manage',
      'inventory.manage',
      'suppliers.manage',
      'purchases.receive',
    ],
  };

  const existingRolePerms = await countDocs('role_permissions');
  if (existingRolePerms === 0) {
    for (const [roleKey, perms] of Object.entries(rolePermMap)) {
      for (const perm of perms) {
        await upsertDoc('role_permissions', { role_key: roleKey, permission_key: perm }, { role_key: roleKey, permission_key: perm });
      }
    }
  }

  // 3. Default Business Settings (Strictly from DECCAN ENTERPRISES brand identity — no fabricated GSTIN/Bank info)
  const businessDefaults: Record<string, string> = {
    company_name: 'DECCAN ENTERPRISES',
    marathi_name: 'डेक्कन एंटरप्राइजेज',
    business_type: 'Surgical Products Wholesaler',
    tagline: 'Delivering Quality Healthcare Products with Trust.',
    phone: '+91 91753 59798',
    whatsapp: '919175359798',
    email: 'deccanenterprises.in@gmail.com',
    website: '',
    address:
      'Gut No. 137, Kasturi Park, Shop No. 3, Plot No. 42, Vijayant Nagar, Satara Deolai Parisar, Chhatrapati Sambhajinagar, Maharashtra – 431010, India.',
    gstin: '',
    bank_name: '',
    bank_account_no: '',
    bank_ifsc: '',
    bank_branch: '',
    currency: 'INR',
    currency_symbol: '₹',
    timezone: 'Asia/Kolkata',
    date_format: 'DD/MM/YYYY',
    invoice_prefix: 'DE-INV-',
    quotation_prefix: 'DE-QT-',
    order_prefix: 'DE-ORD-',
    po_prefix: 'DE-PO-',
    default_payment_terms: 'Net 15 Days',
    default_quotation_validity_days: '15',
    default_gst_rate: '12',
    terms_and_conditions:
      '1. Goods once sold will not be taken back unless manufacturing defect is reported within 48 hours.\n2. All disputes subject to Chhatrapati Sambhajinagar jurisdiction.\n3. Delayed payments beyond due date may attract applicable interest.',
  };

  for (const [key, value] of Object.entries(businessDefaults)) {
    const exists = await countDocs('business_settings', { key });
    if (exists === 0) {
      await upsertDoc('business_settings', { key }, { key, value });
    }
  }

  // 4. Default Website Settings (Synced with Brand Identity Presentation)
  const websiteDefaults: Record<string, unknown> = {
    hero_badge: 'Chhatrapati Sambhajinagar · Surgical Products Wholesaler',
    hero_headline: 'Delivering Quality Healthcare Products with Trust.',
    hero_subheadline:
      'DECCAN ENTERPRISES (डेक्कन एंटरप्राइजेज) supplies verified surgical instruments, sterile hospital consumables, wound care dressings, and clinical diagnostics to hospitals, clinics, and medical stores across Maharashtra.',
    about_title: 'Your Reliable Healthcare Supply Partner in Maharashtra',
    about_story:
      'Headquartered in Chhatrapati Sambhajinagar, DECCAN ENTERPRISES bridges clinical institutions and surgical manufacturers with dependable inventory availability, transparent wholesale pricing, and prompt dispatch.',
    mission: 'To deliver high-quality surgical products with trust and reliability.',
    vision: "To be Maharashtra's most trusted partner in healthcare excellence.",
    values: 'Quality | Integrity | Trust | Customer Focus | Excellence',
    google_rating: '5.0',
    google_review_count: '12',
    why_choose_us: [
      {
        title: 'Premium Quality',
        description: 'Every surgical instrument and sterile consumable is sourced from verified medical-grade manufacturers with strict batch traceability.',
      },
      {
        title: 'Wide Range',
        description: 'Comprehensive wholesale inventory covering OT instruments, disposable PPE, sutures, IV sets, and diagnostic essentials.',
      },
      {
        title: 'Affordable Price',
        description: 'Direct wholesale margins tailored for hospitals, nursing homes, clinics, and retail pharmacies across Maharashtra.',
      },
      {
        title: 'Fast Delivery',
        description: 'Streamlined order dispatch from our Satara Deolai Parisar distribution hub in Chhatrapati Sambhajinagar.',
      },
      {
        title: 'Excellent Support',
        description: 'Dedicated quotation assistance, GST-compliant billing, and responsive coordination over phone and WhatsApp.',
      },
    ],
    testimonials: [
      {
        reviewer: 'Dr. Rajesh Deshmukh',
        role: 'Medical Director · Sahyadri Surgical Clinic',
        rating: 5,
        text: 'Consistent supply of sterile consumables and surgical sutures. Quotations and GST billing are always prompt and transparent.',
      },
      {
        reviewer: 'Snehal Kulkarni',
        role: 'Procurement Lead · Lifeline Multispeciality Hospital',
        rating: 5,
        text: 'Dependable wholesale partner in Chhatrapati Sambhajinagar. Urgent OT orders are dispatched quickly without compromise on packaging.',
      },
      {
        reviewer: 'Amit Patil',
        role: 'Proprietor · CarePlus Medical & Surgicals',
        rating: 5,
        text: 'Wide range of genuine surgical products at fair wholesale rates. Communication and stock updates are effortless.',
      },
    ],
    seo_title: 'DECCAN ENTERPRISES | Surgical Products Wholesaler in Chhatrapati Sambhajinagar',
    seo_description:
      'Wholesale surgical instruments, hospital disposables, wound care, and clinical diagnostics in Maharashtra. Delivering Quality Healthcare Products with Trust.',
  };

  for (const [key, val] of Object.entries(websiteDefaults)) {
    const exists = await countDocs('website_settings', { key });
    if (exists === 0) {
      const value = typeof val === 'string' ? val : JSON.stringify(val);
      await upsertDoc('website_settings', { key }, { key, value });
    }
  }

  // 5. Initial Product Categories & Published Wholesale Catalogue (idempotent)
  const catCount = await countDocs('product_categories');
  if (catCount === 0) {
    const categories = [
      {
        name: 'Surgical Instruments',
        slug: 'surgical-instruments',
        description: 'Precision stainless steel forceps, surgical scissors, needle holders, and OT instrument sets.',
        image_url: '/src/assets/images/category_surgical_instruments_1797073157906.jpg',
        sort_order: 1,
      },
      {
        name: 'Sterile Disposables & PPE',
        slug: 'sterile-disposables-ppe',
        description: 'Powder-free surgical gloves, 3-ply & N95 masks, sterile syringes, and disposable gowns.',
        image_url: '/src/assets/images/category_disposables_ppe_1797073157317.jpg',
        sort_order: 2,
      },
      {
        name: 'Diagnostic & Monitoring',
        slug: 'diagnostic-monitoring',
        description: 'Clinical stethoscopes, fingertip pulse oximeters, BP monitors, and bedside diagnostic devices.',
        image_url: '/src/assets/images/category_diagnostic_woundcare_1797073158260.jpg',
        sort_order: 3,
      },
      {
        name: 'Wound Care & Sutures',
        slug: 'wound-care-sutures',
        description: 'Sterile abdominal dressing packs, absorbable & non-absorbable sutures, gauze, and surgical tapes.',
        image_url: '/src/assets/images/category_diagnostic_woundcare_1797073158260.jpg',
        sort_order: 4,
      },
      {
        name: 'IV & Infusion Therapy',
        slug: 'iv-infusion-therapy',
        description: 'Sterile EO-treated IV infusion sets, IV cannulas, scalp vein sets, and fluid administration lines.',
        image_url: '/src/assets/images/category_disposables_ppe_1797073157317.jpg',
        sort_order: 5,
      },
      {
        name: 'Hospital & OT Supplies',
        slug: 'hospital-ot-supplies',
        description: 'Sterilization pouches, surgical drapes, stainless kidney trays, and ward utility consumables.',
        image_url: '/src/assets/images/hero_surgical_supply_1797073156184.jpg',
        sort_order: 6,
      },
    ];

    const catIds: Record<string, number> = {};
    for (const c of categories) {
      const inserted = await insertDoc('product_categories', {
        name: c.name,
        slug: c.slug,
        description: c.description,
        image_url: c.image_url,
        sort_order: c.sort_order,
        is_active: 1,
      });
      catIds[c.slug] = Number(inserted['id']);
    }

    const prodCount = await countDocs('products');
    if (prodCount === 0) {
      const initialProducts = [
        {
          name: 'Stainless Steel Hemostatic Forceps & OT Tray Set',
          sku: 'DE-SUR-101',
          categorySlug: 'surgical-instruments',
          description:
            'Autoclavable medical-grade stainless steel artery forceps, surgical scissors, and needle holders suited for operation theatres and outpatient procedure rooms.',
          specifications: 'Material: Surgical Grade Stainless Steel · Finish: Satin Matte · Reusable / Autoclavable',
          hsn_code: '9018',
          gst_rate: 12,
          unit: 'Set',
          min_stock_level: 10,
          current_stock: 42,
          is_featured: 1,
          image_url: '/src/assets/images/category_surgical_instruments_1797073157906.jpg',
        },
        {
          name: 'Sterile Powder-Free Latex Surgical Gloves (Box of 50 Pairs)',
          sku: 'DE-DIS-201',
          categorySlug: 'sterile-disposables-ppe',
          description:
            'Micro-textured, anatomically shaped sterile surgical gloves in sealed peel-pouches for reliable tactile sensitivity in surgical and clinical procedures.',
          specifications: 'Sizes: 6.5, 7.0, 7.5, 8.0 · Sterilization: EO / Gamma · Single-Use Sterile',
          hsn_code: '4015',
          gst_rate: 12,
          unit: 'Box',
          min_stock_level: 25,
          current_stock: 180,
          is_featured: 1,
          image_url: '/src/assets/images/category_disposables_ppe_1797073157317.jpg',
        },
        {
          name: 'Sterile IV Infusion Set with Precision Roller Clamp',
          sku: 'DE-INF-301',
          categorySlug: 'iv-infusion-therapy',
          description:
            'Non-DEHP medical PVC infusion tubing with transparent drip chamber, fluid filter, and luer-lock connector for accurate gravity infusion.',
          specifications: 'Tubing Length: 180 cm · Drop Factor: 20 drops/ml · EO Sterilized Individual Pack',
          hsn_code: '9018',
          gst_rate: 12,
          unit: 'Pack of 25',
          min_stock_level: 20,
          current_stock: 140,
          is_featured: 1,
          image_url: '/src/assets/images/category_disposables_ppe_1797073157317.jpg',
        },
        {
          name: 'Clinical Dual-Head Stethoscope & Fingertip Pulse Oximeter Kit',
          sku: 'DE-DIA-401',
          categorySlug: 'diagnostic-monitoring',
          description:
            'Acoustic dual-head clinical stethoscope paired with an LED fingertip SpO2 and pulse rate monitor for rapid OPD and ward vitals screening.',
          specifications: 'SpO2 Range: 70–99% · Dual-Frequency Acoustic Chestpiece · Latex-Free Tubing',
          hsn_code: '9018',
          gst_rate: 12,
          unit: 'Unit',
          min_stock_level: 8,
          current_stock: 28,
          is_featured: 1,
          image_url: '/src/assets/images/category_diagnostic_woundcare_1797073158260.jpg',
        },
        {
          name: 'Sterile Abdominal Dressing Pack & Absorbable Surgical Sutures',
          sku: 'DE-WND-501',
          categorySlug: 'wound-care-sutures',
          description:
            'Ready-to-use post-operative sterile abdominal dressing pads alongside braided absorbable polyglactin surgical sutures in sterile foil packs.',
          specifications: 'Sterile EO Pack · High-Absorbency Cotton Gauze · Reverse Cutting Needle Options',
          hsn_code: '3005',
          gst_rate: 12,
          unit: 'Box',
          min_stock_level: 15,
          current_stock: 76,
          is_featured: 1,
          image_url: '/src/assets/images/category_diagnostic_woundcare_1797073158260.jpg',
        },
        {
          name: 'Sterile Surgical Drape & OT Procedure Pack',
          sku: 'DE-HOS-601',
          categorySlug: 'hospital-ot-supplies',
          description:
            'Fluid-repellent SMS non-woven sterile surgical drape packs and sterilization indicator pouches engineered for hospital operating rooms.',
          specifications: 'Material: Medical-Grade SMS Non-Woven · Fluid Resistant · Individually Sterile Sealed',
          hsn_code: '6210',
          gst_rate: 12,
          unit: 'Pack',
          min_stock_level: 12,
          current_stock: 64,
          is_featured: 1,
          image_url: '/src/assets/images/hero_surgical_supply_1797073156184.jpg',
        },
      ];

      for (const p of initialProducts) {
        const code = await nextSequentialCode('DE-PRD-', 'products');
        const created = await insertDoc('products', {
          product_code: code,
          name: p.name,
          sku: p.sku,
          barcode: '',
          category_id: catIds[p.categorySlug] ?? null,
          manufacturer: '',
          description: p.description,
          specifications: p.specifications,
          purchase_price: 0,
          selling_price: 0,
          wholesale_price: 0,
          gst_rate: p.gst_rate,
          hsn_code: p.hsn_code,
          unit: p.unit,
          min_stock_level: p.min_stock_level,
          current_stock: p.current_stock,
          allow_negative_override: 0,
          visibility: 'Published',
          is_featured: p.is_featured,
        });
        await insertDoc('product_images', {
          product_id: Number(created['id']),
          image_url: p.image_url,
          is_primary: 1,
          sort_order: 0,
        });
      }
    }
  }
}
