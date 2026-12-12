export interface PublicBusinessInfo {
  company_name: string;
  marathi_name: string;
  business_type: string;
  tagline: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  logo_url?: string;
}

export interface WhyChooseUsItem {
  title: string;
  description: string;
}

export interface TestimonialItem {
  reviewer: string;
  role: string;
  rating: number;
  text: string;
}

export interface PublicWebsiteSettings {
  hero_badge: string;
  hero_headline: string;
  hero_subheadline: string;
  about_title: string;
  about_story: string;
  mission: string;
  vision: string;
  values: string;
  google_rating: string;
  google_review_count: string;
  why_choose_us: WhyChooseUsItem[];
  testimonials: TestimonialItem[];
  seo_title: string;
  seo_description: string;
}

export interface ProductCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
  image_url: string;
  sort_order: number;
  is_active?: number;
  product_count?: number;
}

export interface PublicProduct {
  id: number;
  product_code: string;
  name: string;
  sku: string;
  category_id: number | null;
  category_name: string | null;
  category_slug: string | null;
  manufacturer: string;
  description: string;
  specifications: string;
  unit: string;
  availability: 'In Stock' | 'Limited Stock' | 'Out of Stock';
  is_featured: boolean;
  images: string[];
}

export interface AuthUser {
  id: number;
  uid: string;
  full_name: string;
  email: string;
  phone: string;
  role_key: 'owner' | 'admin' | 'sales_staff' | 'inventory_staff';
  two_fa_enabled: number;
  permissions: string[];
}

export interface AdminProduct extends PublicProduct {
  barcode: string;
  purchase_price: number;
  selling_price: number;
  wholesale_price: number;
  gst_rate: number;
  hsn_code: string;
  min_stock_level: number;
  current_stock: number;
  allow_negative_override: boolean;
  visibility: 'Published' | 'Draft' | 'Archived';
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: number;
  lead_code: string;
  customer_name: string;
  organization_name: string;
  phone: string;
  email: string;
  location: string;
  interested_products: string;
  quantity_required: string;
  message: string;
  source: string;
  status: 'New Lead' | 'Contacted' | 'Interested' | 'Quotation Sent' | 'Negotiation' | 'Converted' | 'Lost';
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  assigned_user_id: number | null;
  assigned_user_name?: string;
  follow_up_date: string | null;
  notes: string;
  converted_customer_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: number;
  customer_code: string;
  name: string;
  organization_name: string;
  customer_type: string;
  phone: string;
  email: string;
  gstin: string;
  billing_address: string;
  shipping_address: string;
  city: string;
  state: string;
  pin_code: string;
  notes: string;
  source_lead_id: number | null;
  is_archived: number;
  outstanding_balance?: number;
  order_count?: number;
  created_at: string;
}

export interface Supplier {
  id: number;
  supplier_code: string;
  name: string;
  company_name: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  contact_person: string;
  notes: string;
  po_count?: number;
  payable_balance?: number;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  link_module: string;
  link_id: number | null;
  is_read: number;
  created_at: string;
}
