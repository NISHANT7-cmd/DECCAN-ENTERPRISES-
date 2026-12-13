import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardList,
  Compass,
  Eye,
  FileText,
  HeartHandshake,
  Headset,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Package,
  Phone,
  Search,
  ShieldCheck,
  Star,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { DeccanLogo } from '../components/DeccanLogo.tsx';
import { Modal, StatusLabel } from '../components/ui/SharedUI.tsx';
import { apiFetch } from '../lib/api.ts';
import type {
  ProductCategory,
  PublicBusinessInfo,
  PublicProduct,
  PublicWebsiteSettings,
} from '../types/index.ts';

type PublicPage = 'home' | 'about' | 'products' | 'why-choose-us' | 'contact';

interface PublicWebsiteProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

const PATH_TO_PAGE: Record<string, PublicPage> = {
  '/': 'home',
  '/about': 'about',
  '/products': 'products',
  '/why-choose-us': 'why-choose-us',
  '/contact': 'contact',
};

const PAGE_TO_PATH: Record<PublicPage, string> = {
  home: '/',
  about: '/about',
  products: '/products',
  'why-choose-us': '/why-choose-us',
  contact: '/contact',
};

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({ currentPath, onNavigate }) => {
  const activePage: PublicPage = PATH_TO_PAGE[currentPath] ?? 'home';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [business, setBusiness] = useState<PublicBusinessInfo>({
    company_name: 'DECCAN ENTERPRISES',
    marathi_name: 'डेक्कन एंटरप्राइजेज',
    business_type: 'Surgical Products Wholesaler',
    tagline: 'Delivering Quality Healthcare Products with Trust.',
    phone: '+91 91753 59798',
    whatsapp: '919175359798',
    email: 'deccanenterprises.in@gmail.com',
    address:
      'Gut No. 137, Kasturi Park, Shop No. 3, Plot No. 42, Vijayant Nagar, Satara Deolai Parisar, Chhatrapati Sambhajinagar, Maharashtra – 431010, India.',
  });
  const [website, setWebsite] = useState<PublicWebsiteSettings | null>(null);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [products, setProducts] = useState<PublicProduct[]>([]);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedProduct, setSelectedProduct] = useState<PublicProduct | null>(null);

  // Enquiry Form State
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [enquiryForm, setEnquiryForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    organization: '',
    product_requirements: '',
    quantity_required: '',
    message: '',
    website_hp: '',
  });
  const [submittingEnquiry, setSubmittingEnquiry] = useState(false);
  const [enquiryError, setEnquiryError] = useState<string | null>(null);
  const [enquirySuccess, setEnquirySuccess] = useState<{ enquiryId: string; createdAt: string } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{
      business: PublicBusinessInfo;
      website: PublicWebsiteSettings;
      categories: ProductCategory[];
      products: PublicProduct[];
    }>('/api/public/bootstrap')
      .then((res) => {
        if (!active) return;
        setBusiness(res.business);
        setWebsite(res.website);
        setCategories(res.categories);
        setProducts(res.products);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load catalog');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat =
        selectedCategory === 'all' || String(p.category_id) === selectedCategory || p.category_slug === selectedCategory;
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.category_name ?? '').toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [products, searchQuery, selectedCategory]);

  const navigatePage = (page: PublicPage, categorySlug?: string) => {
    setMobileMenuOpen(false);
    if (categorySlug) {
      setSelectedCategory(categorySlug);
    }
    onNavigate(PAGE_TO_PATH[page]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openQuoteWithProduct = (productName?: string) => {
    setEnquiryError(null);
    setEnquirySuccess(null);
    if (productName) {
      setEnquiryForm((prev) => ({ ...prev, product_requirements: productName }));
    }
    setQuoteModalOpen(true);
  };

  const scrollToSection = (sectionId: string, fallback?: () => void) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    fallback?.();
  };

  // Preserve custom CMS edits while cleanly defaulting away from legacy seed copy
  const legacyHeroBadge = 'Chhatrapati Sambhajinagar · Surgical Products Wholesaler';
  const legacyHeroHeadline = 'Delivering Quality Healthcare Products with Trust.';
  const legacyHeroSub =
    'DECCAN ENTERPRISES (डेक्कन एंटरप्राइजेज) supplies verified surgical instruments, sterile hospital consumables, wound care dressings, and clinical diagnostics to hospitals, clinics, and medical stores across Maharashtra.';

  const heroEyebrow =
    website?.hero_badge && website.hero_badge !== legacyHeroBadge
      ? website.hero_badge
      : 'DECCAN ENTERPRISES · SURGICAL & HEALTHCARE SUPPLIES';
  const customHeroHeadline =
    website?.hero_headline && website.hero_headline !== legacyHeroHeadline ? website.hero_headline : null;
  const heroDescription =
    website?.hero_subheadline && website.hero_subheadline !== legacyHeroSub
      ? website.hero_subheadline
      : 'Your trusted partner for surgical and healthcare products, bringing quality, reliability and dependable service to healthcare businesses.';

  const handleEnquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnquiryError(null);
    if (!enquiryForm.full_name.trim() || !enquiryForm.phone.trim() || !enquiryForm.product_requirements.trim()) {
      setEnquiryError('Please fill in your full name, phone number, and product requirements.');
      return;
    }
    setSubmittingEnquiry(true);
    try {
      const res = await apiFetch<{ enquiryId: string; createdAt: string }>('/api/public/enquiries', {
        method: 'POST',
        body: JSON.stringify(enquiryForm),
      });
      setEnquirySuccess({ enquiryId: res.enquiryId, createdAt: res.createdAt });
      setEnquiryForm({
        full_name: '',
        phone: '',
        email: '',
        organization: '',
        product_requirements: '',
        quantity_required: '',
        message: '',
        website_hp: '',
      });
    } catch (err) {
      setEnquiryError(err instanceof Error ? err.message : 'Unable to submit enquiry');
    } finally {
      setSubmittingEnquiry(false);
    }
  };

  const cleanWhatsapp = business.whatsapp.replace(/\D/g, '') || '919175359798';
  const whatsappUrl = (text: string) =>
    `https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(text)}`;

  const whyItems = website?.why_choose_us ?? [];
  const testimonials = website?.testimonials ?? [];

  const renderEnquiryFormFields = () => (
    <form onSubmit={handleEnquirySubmit} className="space-y-4">
      {enquirySuccess ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-[#22C55E]" />
          <h4 className="mt-3 font-heading text-lg font-semibold text-[#102A43]">
            Quotation Request Submitted
          </h4>
          <p className="mt-1 text-sm text-[#64748B]">
            Reference ID: <span className="font-mono font-semibold text-[#102A43]">{enquirySuccess.enquiryId}</span>
          </p>
          <p className="mt-2 text-sm text-[#64748B]">
            Our wholesale desk at {business.company_name} has logged your enquiry and will respond shortly.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => setEnquirySuccess(null)}
              className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#102A43] hover:bg-[#F8FBFD]"
            >
              Submit Another Enquiry
            </button>
            <a
              href={whatsappUrl(`Hello DECCAN ENTERPRISES, I submitted enquiry ${enquirySuccess.enquiryId}. Please share quotation details.`)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-lg bg-[#00C853] px-4 py-2 text-sm font-medium text-white hover:bg-emerald-600"
            >
              <MessageCircle className="h-4 w-4" />
              Follow Up on WhatsApp
            </a>
          </div>
        </div>
      ) : (
        <>
          {enquiryError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {enquiryError}
            </div>
          )}
          {/* Honeypot anti-spam field */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={enquiryForm.website_hp}
            onChange={(e) => setEnquiryForm((p) => ({ ...p, website_hp: e.target.value }))}
            className="hidden"
            aria-hidden="true"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#102A43]">
                Full Name <span className="text-[#EF4444]">*</span>
              </label>
              <input
                type="text"
                required
                value={enquiryForm.full_name}
                onChange={(e) => setEnquiryForm((p) => ({ ...p, full_name: e.target.value }))}
                placeholder="Dr. / Mr. / Ms. Full Name"
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none focus:ring-2 focus:ring-[#005EB8]/15"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#102A43]">
                Phone Number <span className="text-[#EF4444]">*</span>
              </label>
              <input
                type="tel"
                required
                value={enquiryForm.phone}
                onChange={(e) => setEnquiryForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+91 9XXXXXXXXX"
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none focus:ring-2 focus:ring-[#005EB8]/15"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#102A43]">Email Address</label>
              <input
                type="email"
                value={enquiryForm.email}
                onChange={(e) => setEnquiryForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="procurement@hospital.org"
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none focus:ring-2 focus:ring-[#005EB8]/15"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#102A43]">
                Organization / Hospital / Clinic
              </label>
              <input
                type="text"
                value={enquiryForm.organization}
                onChange={(e) => setEnquiryForm((p) => ({ ...p, organization: e.target.value }))}
                placeholder="Hospital, Clinic, or Medical Store"
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none focus:ring-2 focus:ring-[#005EB8]/15"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-[#102A43]">
                Product Requirements <span className="text-[#EF4444]">*</span>
              </label>
              <input
                type="text"
                required
                value={enquiryForm.product_requirements}
                onChange={(e) => setEnquiryForm((p) => ({ ...p, product_requirements: e.target.value }))}
                placeholder="e.g., Surgical Gloves, IV Infusion Sets, Forceps"
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none focus:ring-2 focus:ring-[#005EB8]/15"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#102A43]">Quantity Required</label>
              <input
                type="text"
                value={enquiryForm.quantity_required}
                onChange={(e) => setEnquiryForm((p) => ({ ...p, quantity_required: e.target.value }))}
                placeholder="e.g., 50 Boxes"
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none focus:ring-2 focus:ring-[#005EB8]/15"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#102A43]">Message / Delivery Notes</label>
            <textarea
              rows={3}
              value={enquiryForm.message}
              onChange={(e) => setEnquiryForm((p) => ({ ...p, message: e.target.value }))}
              placeholder="Specify required sizes, delivery timeline, or GST billing notes..."
              className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none focus:ring-2 focus:ring-[#005EB8]/15"
            />
          </div>

          <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#64748B]">Direct desk: {business.phone}</p>
            <button
              type="submit"
              disabled={submittingEnquiry}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#005EB8] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#004c96] disabled:opacity-50 sm:w-auto"
            >
              <ClipboardList className="h-4 w-4" />
              {submittingEnquiry ? 'Submitting...' : 'Submit Quotation Request'}
            </button>
          </div>
        </>
      )}
    </form>
  );

  const renderProductCard = (product: PublicProduct) => (
    <article
      key={product.id}
      className="group flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white transition-colors hover:border-[#00B4DB]"
    >
      <button
        type="button"
        onClick={() => setSelectedProduct(product)}
        className="relative aspect-[4/3] w-full overflow-hidden bg-[#F8FBFD] text-left"
      >
        {product.images[0] ? (
          <img
            src={product.images[0]}
            alt={product.name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#F8FBFD] to-sky-50 p-6 text-[#005EB8]">
            <Package className="h-10 w-10 opacity-70" />
            <span className="mt-2 text-xs font-medium text-[#64748B]">{product.sku}</span>
          </div>
        )}
      </button>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
          <span className="truncate">{product.category_name || 'Surgical Supply'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono shrink-0">{product.sku}</span>
        </div>
        <h3 className="mt-2 font-heading text-base font-semibold leading-snug text-[#102A43]">
          <button
            type="button"
            onClick={() => setSelectedProduct(product)}
            className="text-left hover:text-[#005EB8] transition-colors"
          >
            {product.name}
          </button>
        </h3>
        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#64748B]">{product.description}</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#E2E8F0] pt-4">
          <StatusLabel status={product.availability} />
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => setSelectedProduct(product)}
              className="min-h-[40px] sm:min-h-0 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43] hover:bg-[#F8FBFD]"
            >
              Details
            </button>
            <button
              type="button"
              onClick={() => openQuoteWithProduct(`${product.name} (${product.sku})`)}
              className="min-h-[40px] sm:min-h-0 rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#004c96]"
            >
              Enquire
            </button>
          </div>
        </div>
      </div>
    </article>
  );

  const navItems: Array<{ page: PublicPage; label: string }> = [
    { page: 'home', label: 'Home' },
    { page: 'about', label: 'About Us' },
    { page: 'products', label: 'Products' },
    { page: 'why-choose-us', label: 'Why Choose Us' },
    { page: 'contact', label: 'Contact' },
  ];

  const pillarIcons = [Award, Package, Wallet, Truck, Headset];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FBFD] text-[#102A43]">
      {/* Strict 3-Zone Single-Row Top Bar */}
      <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 sm:py-3.5 md:gap-4 lg:gap-8 lg:px-8">
          <button
            type="button"
            onClick={() => navigatePage('home')}
            className="shrink-0 text-left focus:outline-none"
          >
            <DeccanLogo variant="color" compact />
          </button>

          <nav className="hidden md:flex items-center md:gap-4 lg:gap-7">
            {navItems.map((item) => {
              const isActive = activePage === item.page;
              return (
                <button
                  key={item.page}
                  type="button"
                  onClick={() => navigatePage(item.page)}
                  className={`whitespace-nowrap shrink-0 text-[13px] lg:text-sm font-medium transition-colors border-b-2 py-1 ${
                    isActive
                      ? 'border-[#005EB8] text-[#005EB8]'
                      : 'border-transparent text-[#64748B] hover:text-[#102A43]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => openQuoteWithProduct()}
              className="hidden sm:inline-flex items-center gap-2 rounded-lg bg-[#005EB8] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#004c96] md:text-sm md:px-4 whitespace-nowrap shrink-0"
            >
              Request Quote
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#102A43] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[#E2E8F0] bg-white px-4 py-3 shadow-lg md:hidden">
            <div className="flex flex-col gap-1">
              {navItems.map((item) => (
                <button
                  key={item.page}
                  type="button"
                  onClick={() => navigatePage(item.page)}
                  className={`min-h-[44px] rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                    activePage === item.page ? 'bg-sky-50 text-[#005EB8]' : 'text-[#102A43] hover:bg-[#F8FBFD]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openQuoteWithProduct();
                }}
                className="mt-2 min-h-[44px] rounded-lg bg-[#005EB8] px-4 py-2.5 text-center text-sm font-semibold text-white"
              >
                Request Quote
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        {error && (
          <div className="mx-auto mt-6 max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          </div>
        )}

        {/* HOME PAGE */}
        {activePage === 'home' && (
          <>
            {/* Hero Section matching attached editorial healthcare design */}
            <section className="relative overflow-hidden bg-[#F4F9FE]">
              {/* Desktop & Tablet Full-Bleed Right Surgical Photography Backdrop */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 hidden md:block"
              >
                <img
                  src="/src/assets/images/hero_clinical_table_seamless_1797173617226.jpg"
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-full w-full object-cover object-right-bottom"
                />
                {/* Soft left-side icy-white fade for crisp text contrast */}
                <div className="absolute inset-0 bg-gradient-to-r from-[#F3F8FE] via-[#F3F8FE]/90 via-45% to-transparent" />
              </div>

              {/* Mobile Continuous Background: Soft Upper-Right OT Lamp Glow + Seamless Clinical Wash */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 md:hidden"
              >
                <img
                  src="/src/assets/images/hero_clinical_table_seamless_1797173617226.jpg"
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-[62%] w-full object-cover object-[95%_10%] opacity-55"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#F7FBFF] via-[#F4F9FE]/88 via-55% to-[#F4F9FE]/30" />
                <div className="absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-[#F4F9FE] via-[#F4F9FE]/90 to-transparent" />
                {/* Mobile Upper-Right Sweeping Cyan Diagonal Curve */}
                <svg
                  viewBox="0 0 390 480"
                  preserveAspectRatio="none"
                  className="absolute inset-0 h-full w-full"
                >
                  <defs>
                    <linearGradient id="mobileTopArc" x1="100%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#00B4DB" stopOpacity="0.52" />
                      <stop offset="55%" stopColor="#0088D1" stopOpacity="0.32" />
                      <stop offset="100%" stopColor="#0077C8" stopOpacity="0.06" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M 390 38 C 318 98, 250 172, 196 278 L 236 286 C 282 190, 336 124, 390 80 Z"
                    fill="url(#mobileTopArc)"
                  />
                </svg>
              </div>

              {/* Sweeping Translucent & Cyan-Blue Curved Brand Arcs (Desktop & Tablet) */}
              <svg
                aria-hidden="true"
                viewBox="0 0 1440 720"
                preserveAspectRatio="xMidYMid slice"
                className="pointer-events-none absolute inset-0 z-[2] hidden h-full w-full md:block"
              >
                <defs>
                  <linearGradient id="deccanArcRibbon" x1="0%" y1="0%" x2="10%" y2="100%">
                    <stop offset="0%" stopColor="#00B4DB" stopOpacity="0.88" />
                    <stop offset="55%" stopColor="#0082C8" stopOpacity="0.92" />
                    <stop offset="100%" stopColor="#005EB8" stopOpacity="0.95" />
                  </linearGradient>
                  <linearGradient id="deccanSoftWash" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#D6EAFC" stopOpacity="0.48" />
                    <stop offset="100%" stopColor="#E6F2FD" stopOpacity="0.22" />
                  </linearGradient>
                </defs>
                {/* Wide translucent curved wash behind central-right stage */}
                <path
                  d="M 1030 -40 C 760 155, 675 430, 815 740 L 1480 740 L 1480 -40 Z"
                  fill="url(#deccanSoftWash)"
                />
                {/* Crisp cyan-blue sweeping D-inspired arc behind instruments */}
                <path
                  d="M 1058 -40 C 860 190, 868 440, 1020 715 L 1068 715 C 918 440, 912 195, 1110 -40 Z"
                  fill="url(#deccanArcRibbon)"
                />
              </svg>

              {/* Main Hero Content Container */}
              <div className="relative z-10 mx-auto max-w-7xl px-4 pb-2 pt-5 sm:px-6 sm:pb-4 sm:pt-10 md:pb-24 md:pt-14 lg:pb-28 lg:pt-16 lg:px-8">
                <div className="max-w-xl md:max-w-[500px] lg:max-w-[565px]">
                  {/* Top Eyebrow Tag with Left Cyan Bar */}
                  <div className="hero-animate-1 inline-flex max-w-full items-center overflow-hidden rounded-lg bg-[#E3F0FC]/95 shadow-[inset_0_0_0_1px_rgba(0,94,184,0.08)]">
                    <span
                      className="w-1.5 shrink-0 self-stretch bg-gradient-to-b from-[#00B4DB] to-[#005EB8]"
                      aria-hidden="true"
                    />
                    <span className="px-2.5 py-1.5 text-[9.5px] font-bold uppercase tracking-[0.03em] text-[#005EB8] sm:px-3.5 sm:text-xs sm:tracking-[0.06em]">
                      {heroEyebrow}
                    </span>
                  </div>

                  {/* Main Headline: 3-line stack on mobile matching mockup, 2-line on desktop */}
                  <h1 className="hero-animate-1 mt-4 font-heading text-[2.15rem] font-bold leading-[1.06] tracking-[-0.03em] text-[#102A43] sm:text-[2.7rem] lg:text-[3.2rem] xl:text-[3.45rem] [text-wrap:balance]">
                    {customHeroHeadline ? (
                      customHeroHeadline
                    ) : (
                      <>
                        <span className="block md:inline">Healthcare </span>
                        <span className="block md:inline">Essentials.</span>
                        <span className="block">
                          <span className="text-[#005EB8]">Delivered</span>{' '}
                          <span className="text-[#005EB8] md:text-[#102A43]">with Trust.</span>
                        </span>
                      </>
                    )}
                  </h1>

                  {/* Concise Supporting Copy */}
                  <p className="hero-animate-2 mt-3.5 max-w-[36ch] text-[14.5px] leading-[1.5] text-[#334E68] sm:mt-4 sm:max-w-[44ch] sm:text-base sm:leading-[1.6]">
                    {heroDescription}
                  </p>

                  {/* Primary & Secondary Action Row */}
                  <div className="hero-animate-2 mt-5 grid grid-cols-2 gap-2.5 sm:mt-6 sm:flex sm:flex-wrap sm:items-center sm:gap-3.5">
                    <button
                      type="button"
                      onClick={() => scrollToSection('home-products', () => navigatePage('products'))}
                      className="group inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#005EB8] px-3 py-2.5 text-[13px] font-semibold text-white shadow-[0_8px_20px_-6px_rgba(0,94,184,0.55)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#004c96] hover:shadow-[0_12px_24px_-6px_rgba(0,94,184,0.65)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005EB8] sm:w-auto sm:gap-2 sm:px-5 sm:py-3 sm:text-sm"
                    >
                      Explore Products
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 sm:h-4 sm:w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => scrollToSection('home-quote', () => openQuoteWithProduct())}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#005EB8]/50 bg-white/95 px-3 py-2.5 text-[13px] font-semibold text-[#005EB8] shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#005EB8] hover:bg-[#F4F9FE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005EB8] sm:w-auto sm:gap-2 sm:px-5 sm:py-3 sm:text-sm"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#005EB8] sm:h-4 sm:w-4" />
                      Request a Quote
                    </button>

                    {/* Desktop/Tablet Inline WhatsApp */}
                    <a
                      href={whatsappUrl('Hello DECCAN ENTERPRISES, I would like to enquire about surgical and healthcare supplies.')}
                      target="_blank"
                      rel="noreferrer"
                      className="hidden md:inline-flex md:min-h-[44px] md:items-center md:justify-start md:gap-2 md:rounded-xl md:px-2 md:py-1.5 md:text-left md:transition-opacity md:duration-200 md:hover:opacity-85 md:focus-visible:outline-2 md:focus-visible:outline-offset-2 md:focus-visible:outline-[#00C853]"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[#00C853] text-[#00C853]">
                        <MessageCircle className="h-4 w-4" />
                      </span>
                      <span className="text-xs font-semibold leading-tight text-[#116438]">
                        Chat on
                        <span className="block">WhatsApp</span>
                      </span>
                    </a>
                  </div>

                  {/* Mobile Centered WhatsApp Action with Flanking Hairline Dividers */}
                  <div className="hero-animate-2 mt-4 flex items-center gap-3 md:hidden">
                    <span className="h-px flex-1 bg-[#D6E3F0]" aria-hidden="true" />
                    <a
                      href={whatsappUrl('Hello DECCAN ENTERPRISES, I would like to enquire about surgical and healthcare supplies.')}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-2 px-1 text-[13px] font-semibold text-[#116438] transition-opacity hover:opacity-80"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[1.75px] border-[#00C853] text-[#00C853]">
                        <MessageCircle className="h-3.5 w-3.5" />
                      </span>
                      <span>Chat on WhatsApp</span>
                    </a>
                    <span className="h-px flex-1 bg-[#D6E3F0]" aria-hidden="true" />
                  </div>

                  {/* Compact Google Rating & Location Trust Row */}
                  <div className="hero-animate-3 mt-3.5 flex items-center justify-between gap-3 pt-1 sm:mt-6 sm:justify-start sm:gap-x-5">
                    <div className="shrink-0">
                      <div className="flex items-center gap-0.5 sm:gap-1" aria-label="5 out of 5 stars">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star key={star} className="h-3.5 w-3.5 fill-[#F5B400] text-[#F5B400] sm:h-4 sm:w-4" />
                        ))}
                      </div>
                      <p className="mt-1 font-heading text-xs font-bold text-[#102A43] tabular-nums md:inline md:font-sans">
                        {website?.google_rating || '5.0'} / 5
                      </p>
                      <span className="hidden text-[#CBD5E1] md:mx-1.5 md:inline" aria-hidden="true">|</span>
                      <p className="text-[11.5px] text-[#334E68] md:inline md:text-xs">
                        {website?.google_review_count || '12'} Google Reviews
                      </p>
                    </div>

                    <div className="h-10 w-px shrink-0 bg-[#C7D8EA] md:h-8" aria-hidden="true" />

                    <div className="flex items-center gap-1.5 text-[11.5px] text-[#334E68] sm:gap-2 sm:text-[13px]">
                      <MapPin className="h-4 w-4 shrink-0 text-[#005EB8] sm:h-5 sm:w-5" />
                      <span className="leading-snug">
                        Chhatrapati Sambhajinagar,
                        <br /> Maharashtra
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Mobile Seamless Full-Bleed Surgical Showcase Stage */}
              <div className="relative z-10 -mt-1 h-[250px] w-full overflow-hidden sm:h-[340px] md:hidden">
                <img
                  src="/src/assets/images/hero_clinical_table_seamless_1797173617226.jpg"
                  alt="Surgical instruments, stainless steel kidney tray, blue surgical drapes, gauze rolls, and medical supplies"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="pointer-events-none absolute bottom-0 right-0 h-[138%] w-auto max-w-none"
                />
                {/* Soft top seamless blend into copy area */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[#F4F9FE] via-[#F4F9FE]/80 to-transparent"
                />
                {/* Lower-Left Sweeping Cyan-Blue Arc Curve tucked cleanly beside stainless kidney bowl */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 390 250"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full mix-blend-multiply"
                >
                  <defs>
                    <linearGradient id="mobileBottomLeftArc" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#00B4DB" stopOpacity="0.9" />
                      <stop offset="100%" stopColor="#005EB8" stopOpacity="0.95" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M -10 74 C 24 118, 60 150, 118 172 L 88 196 C 40 176, 12 148, -10 118 Z"
                    fill="url(#mobileBottomLeftArc)"
                  />
                </svg>
              </div>

              {/* Bottom Two-Tone Cyan & Deccan Blue Sweeping Wave */}
              <svg
                aria-hidden="true"
                viewBox="0 0 1440 88"
                preserveAspectRatio="none"
                className="pointer-events-none absolute bottom-0 left-0 z-20 h-9 w-full sm:h-11 md:h-14 lg:h-[68px]"
              >
                {/* Cyan Secondary Crest on Right */}
                <path
                  d="M 880 88 C 1090 48, 1265 18, 1440 6 L 1440 88 Z"
                  fill="#00B4DB"
                />
                {/* Primary Deep Deccan Blue Sweeping Wave */}
                <path
                  d="M 0 88 C 460 85, 980 62, 1440 24 L 1440 88 Z"
                  fill="#005EB8"
                />
              </svg>
            </section>

            {/* Brand Identity Presentation Strip: Mission · Vision · Values */}
            <section className="bg-gradient-to-b from-[#005EB8] to-[#006EC8] text-white">
              <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 md:grid-cols-3 lg:px-8">
                <div className="flex items-start gap-3.5">
                  <Compass className="mt-0.5 h-6 w-6 shrink-0 text-[#E0F4FF]" />
                  <div>
                    <h2 className="font-heading text-xs font-bold uppercase tracking-wider text-[#E0F4FF]">
                      Our Mission
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-white/95">
                      {website?.mission || 'To deliver high-quality surgical products with trust and reliability.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5 md:border-l md:border-white/20 md:pl-6">
                  <Eye className="mt-0.5 h-6 w-6 shrink-0 text-[#E0F4FF]" />
                  <div>
                    <h2 className="font-heading text-xs font-bold uppercase tracking-wider text-[#E0F4FF]">
                      Our Vision
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-white/95">
                      {website?.vision || "To be Maharashtra's most trusted partner in healthcare excellence."}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5 md:border-l md:border-white/20 md:pl-6">
                  <HeartHandshake className="mt-0.5 h-6 w-6 shrink-0 text-[#E0F4FF]" />
                  <div>
                    <h2 className="font-heading text-xs font-bold uppercase tracking-wider text-[#E0F4FF]">
                      Our Values
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-white/95">
                      {website?.values || 'Quality | Integrity | Trust | Customer Focus | Excellence'}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Product Categories */}
            <section id="home-products" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="font-heading text-2xl font-bold text-[#102A43] sm:text-3xl">
                    Wholesale Product Categories
                  </h2>
                  <p className="mt-1.5 text-sm text-[#64748B]">
                    Structured medical supply lines for hospitals, nursing homes, clinics, and pharmacies.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigatePage('products', 'all')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#005EB8] hover:underline"
                >
                  View Full Catalogue
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => navigatePage('products', String(cat.id))}
                    className="group flex items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4 text-left transition-colors hover:border-[#005EB8]"
                  >
                    <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-[#F8FBFD]">
                      {cat.image_url ? (
                        <img
                          src={cat.image_url}
                          alt={cat.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#005EB8]">
                          <Package className="h-6 w-6" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-heading text-base font-semibold text-[#102A43] group-hover:text-[#005EB8]">
                        {cat.name}
                      </h3>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#64748B]">
                        {cat.description}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            {/* Featured Products */}
            <section className="border-y border-[#E2E8F0] bg-white py-14">
              <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="font-heading text-2xl font-bold text-[#102A43] sm:text-3xl">
                      Featured Surgical Supplies
                    </h2>
                    <p className="mt-1.5 text-sm text-[#64748B]">
                      Live published wholesale inventory — request custom bulk quotations directly.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigatePage('products')}
                    className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm font-medium text-[#102A43] hover:bg-[#F8FBFD]"
                  >
                    Browse All ({products.length})
                  </button>
                </div>

                {loading ? (
                  <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-80 animate-pulse rounded-xl border border-[#E2E8F0] bg-[#F8FBFD]" />
                    ))}
                  </div>
                ) : (
                  <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {products.slice(0, 6).map(renderProductCard)}
                  </div>
                )}
              </div>
            </section>

            {/* Why Choose Us */}
            <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
              <div className="max-w-2xl">
                <h2 className="font-heading text-2xl font-bold text-[#102A43] sm:text-3xl">
                  Why Healthcare Institutions Choose DECCAN ENTERPRISES
                </h2>
                <p className="mt-2 text-sm text-[#64748B]">
                  Built around consistent product authenticity, wholesale affordability, and responsive regional dispatch.
                </p>
              </div>
              <div className="mt-8 grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                {whyItems.map((item, idx) => {
                  const Icon = pillarIcons[idx % pillarIcons.length];
                  return (
                    <div
                      key={item.title}
                      className="rounded-xl border border-[#E2E8F0] bg-white p-5"
                    >
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-50 text-[#005EB8]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <h3 className="mt-4 font-heading text-base font-semibold text-[#102A43]">{item.title}</h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#64748B]">{item.description}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Google Reviews */}
            <section className="border-t border-[#E2E8F0] bg-white py-12 sm:py-14">
              <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-heading text-2xl font-bold text-[#102A43] sm:text-3xl">
                      Verified Google Customer Reviews
                    </h2>
                    <p className="mt-1 text-sm text-[#64748B]">
                      Rated {website?.google_rating || '5.0'} / 5 across {website?.google_review_count || '12'} reviews from hospitals, clinics, and medical stores.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FBFD] px-4 py-2.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className="h-4 w-4 fill-amber-400 text-amber-400" />
                    ))}
                    <span className="ml-2 font-heading text-sm font-bold text-[#102A43] tabular-nums">
                      {website?.google_rating || '5.0'} / 5
                    </span>
                  </div>
                </div>

                <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {testimonials.map((rev, idx) => (
                    <div key={idx} className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FBFD] p-5 sm:p-6">
                      <div>
                        <div className="flex items-center gap-1">
                          {Array.from({ length: rev.rating || 5 }).map((_, s) => (
                            <Star key={s} className="h-4 w-4 fill-amber-400 text-amber-400" />
                          ))}
                        </div>
                        <p className="mt-4 text-sm leading-relaxed text-[#102A43]">“{rev.text}”</p>
                      </div>
                      <div className="mt-5 border-t border-[#E2E8F0] pt-3">
                        <p className="font-heading text-sm font-semibold text-[#102A43]">{rev.reviewer}</p>
                        <p className="text-xs text-[#64748B]">{rev.role}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Quick Contact & Enquiry CTA Section */}
            <section id="home-quote" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
              <div className="grid gap-8 rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-10 lg:grid-cols-12">
                <div className="lg:col-span-5 flex flex-col justify-between">
                  <div>
                    <h2 className="font-heading text-2xl font-bold text-[#102A43] sm:text-3xl">
                      Request a Bulk Quotation
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
                      Share your hospital, clinic, or medical store requirement list. Every enquiry is logged directly into our supply desk with an immediate reference ID.
                    </p>
                    <div className="mt-6 space-y-3 text-sm text-[#102A43]">
                      <a href={`tel:${business.phone.replace(/\s+/g, '')}`} className="flex items-center gap-3 hover:text-[#005EB8]">
                        <Phone className="h-4 w-4 text-[#005EB8]" />
                        <span>{business.phone}</span>
                      </a>
                      <a href={`mailto:${business.email}`} className="flex items-center gap-3 hover:text-[#005EB8]">
                        <Mail className="h-4 w-4 text-[#005EB8]" />
                        <span>{business.email}</span>
                      </a>
                      <div className="flex items-start gap-3 text-[#64748B]">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#005EB8]" />
                        <span>{business.address}</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="lg:col-span-7">{renderEnquiryFormFields()}</div>
              </div>
            </section>
          </>
        )}

        {/* ABOUT US PAGE */}
        {activePage === 'about' && (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="grid items-stretch gap-10 lg:grid-cols-12">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#005EB8]">
                  About {business.company_name} · {business.marathi_name}
                </p>
                <h1 className="mt-2 font-heading text-3xl font-bold text-[#102A43] sm:text-4xl [text-wrap:balance]">
                  {website?.about_title}
                </h1>
                <p className="mt-4 text-base leading-relaxed text-[#64748B]">{website?.about_story}</p>
                <div className="mt-8 space-y-4 border-t border-[#E2E8F0] pt-6">
                  <div>
                    <h3 className="font-heading text-sm font-semibold text-[#005EB8]">Our Mission</h3>
                    <p className="mt-1 text-sm text-[#102A43]">{website?.mission}</p>
                  </div>
                  <div>
                    <h3 className="font-heading text-sm font-semibold text-[#005EB8]">Our Vision</h3>
                    <p className="mt-1 text-sm text-[#102A43]">{website?.vision}</p>
                  </div>
                  <div>
                    <h3 className="font-heading text-sm font-semibold text-[#005EB8]">Our Core Values</h3>
                    <p className="mt-1 text-sm text-[#102A43]">{website?.values}</p>
                  </div>
                </div>
              </div>
              <div className="lg:col-span-6">
                <div className="h-full min-h-[300px] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white">
                  <img
                    src="/src/assets/images/about_medical_warehouse_1797073156078.jpg"
                    alt="DECCAN ENTERPRISES wholesale medical and surgical distribution warehouse"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {/* PRODUCTS CATALOGUE PAGE */}
        {activePage === 'products' && (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-heading text-3xl font-bold text-[#102A43]">Surgical Product Catalogue</h1>
                <p className="mt-1 text-sm text-[#64748B]">
                  Search verified surgical instruments, disposables, and clinical supplies published by {business.company_name}.
                </p>
              </div>
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search product name or SKU..."
                  className="w-full rounded-lg border border-[#E2E8F0] bg-white py-2.5 pl-10 pr-4 text-sm text-[#102A43] placeholder:text-[#94A3B8] focus:border-[#005EB8] focus:outline-none"
                />
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="scrollbar-transparent -mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`min-h-[40px] sm:min-h-0 shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  selectedCategory === 'all'
                    ? 'bg-[#005EB8] text-white'
                    : 'border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#102A43]'
                }`}
              >
                All Categories ({products.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(String(cat.id))}
                  className={`min-h-[40px] sm:min-h-0 shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    selectedCategory === String(cat.id) || selectedCategory === cat.slug
                      ? 'bg-[#005EB8] text-white'
                      : 'border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#102A43]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="h-80 animate-pulse rounded-xl border border-[#E2E8F0] bg-white" />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="mt-10 rounded-xl border border-dashed border-[#E2E8F0] bg-white p-12 text-center">
                <Package className="mx-auto h-10 w-10 text-[#94A3B8]" />
                <h3 className="mt-3 font-heading text-base font-semibold text-[#102A43]">No matching products</h3>
                <p className="mt-1 text-sm text-[#64748B]">
                  Try clearing your search filter or submit a custom product enquiry for specialized items.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                  }}
                  className="mt-4 rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm font-medium text-[#102A43] hover:bg-[#F8FBFD]"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProducts.map(renderProductCard)}
              </div>
            )}
          </section>
        )}

        {/* WHY CHOOSE US PAGE */}
        {activePage === 'why-choose-us' && (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <h1 className="font-heading text-3xl font-bold text-[#102A43] sm:text-4xl">
                Why Choose {business.company_name}
              </h1>
              <p className="mt-2 text-base text-[#64748B]">
                Trusted by hospitals, clinics, and medical stores across Chhatrapati Sambhajinagar and Maharashtra.
              </p>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {whyItems.map((item, idx) => {
                const Icon = pillarIcons[idx % pillarIcons.length];
                return (
                  <div key={item.title} className="rounded-xl border border-[#E2E8F0] bg-white p-6">
                    <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-sky-50 text-[#005EB8]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h2 className="mt-4 font-heading text-lg font-semibold text-[#102A43]">{item.title}</h2>
                    <p className="mt-2 text-sm leading-relaxed text-[#64748B]">{item.description}</p>
                  </div>
                );
              })}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#005EB8] p-6 text-white">
                <ShieldCheck className="h-9 w-9 text-[#E0F4FF]" />
                <h2 className="mt-4 font-heading text-lg font-semibold">Ready for Bulk Procurement?</h2>
                <p className="mt-2 text-sm leading-relaxed text-white/90">
                  Submit your institution’s monthly surgical requirement list for customized wholesale pricing and GST billing.
                </p>
                <button
                  type="button"
                  onClick={() => openQuoteWithProduct()}
                  className="mt-5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#005EB8] hover:bg-sky-50"
                >
                  Request Quote
                </button>
              </div>
            </div>
          </section>
        )}

        {/* CONTACT PAGE */}
        {activePage === 'contact' && (
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-6">
                <div>
                  <h1 className="font-heading text-3xl font-bold text-[#102A43]">Contact {business.company_name}</h1>
                  <p className="mt-1 text-sm font-medium text-[#005EB8]">
                    {business.marathi_name} · {business.business_type}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-[#64748B]">
                    Reach our wholesale supply desk in Chhatrapati Sambhajinagar for hospital tenders, clinic replenishment, and bulk surgical orders.
                  </p>
                </div>

                <div className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-6">
                  <a
                    href={`tel:${business.phone.replace(/\s+/g, '')}`}
                    className="flex items-start gap-3 text-sm text-[#102A43] hover:text-[#005EB8]"
                  >
                    <Phone className="mt-0.5 h-5 w-5 shrink-0 text-[#005EB8]" />
                    <div>
                      <p className="font-semibold">Phone / Wholesale Desk</p>
                      <p className="text-[#64748B]">{business.phone}</p>
                    </div>
                  </a>
                  <a
                    href={`mailto:${business.email}`}
                    className="flex items-start gap-3 text-sm text-[#102A43] hover:text-[#005EB8]"
                  >
                    <Mail className="mt-0.5 h-5 w-5 shrink-0 text-[#005EB8]" />
                    <div>
                      <p className="font-semibold">Email</p>
                      <p className="text-[#64748B]">{business.email}</p>
                    </div>
                  </a>
                  <div className="flex items-start gap-3 text-sm text-[#102A43]">
                    <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#005EB8]" />
                    <div>
                      <p className="font-semibold">Registered Address</p>
                      <p className="leading-relaxed text-[#64748B]">{business.address}</p>
                    </div>
                  </div>
                  <a
                    href={whatsappUrl('Hello DECCAN ENTERPRISES, I would like to connect regarding surgical supplies.')}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#00C853] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Message on WhatsApp
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7 rounded-xl border border-[#E2E8F0] bg-white p-6 sm:p-8">
                <h2 className="font-heading text-xl font-bold text-[#102A43]">Send a Quotation Enquiry</h2>
                <p className="mb-5 mt-1 text-sm text-[#64748B]">
                  All fields marked with * are required. You will receive an enquiry tracking reference upon submission.
                </p>
                {renderEnquiryFormFields()}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Professional Dark Navy Footer */}
      <footer className="bg-[#102A43] text-white">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-12 lg:px-8">
          <div className="md:col-span-5">
            <DeccanLogo variant="white" showTagline />
            <p className="mt-4 text-xs leading-relaxed text-slate-300">
              {business.marathi_name} · {business.business_type} serving hospitals, clinics, diagnostic centres, and pharmacies across Maharashtra.
            </p>
          </div>

          <div className="md:col-span-3">
            <h3 className="font-heading text-xs font-semibold uppercase tracking-wider text-slate-300">
              Navigation
            </h3>
            <ul className="mt-3 space-y-2 text-sm">
              {navItems.map((n) => (
                <li key={n.page}>
                  <button
                    type="button"
                    onClick={() => navigatePage(n.page)}
                    className="text-slate-200 hover:text-white transition-colors"
                  >
                    {n.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="md:col-span-4">
            <h3 className="font-heading text-xs font-semibold uppercase tracking-wider text-slate-300">
              Contact Information
            </h3>
            <div className="mt-3 space-y-2.5 text-sm text-slate-200">
              <p className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-[#00B4DB]" />
                <a href={`tel:${business.phone.replace(/\s+/g, '')}`} className="hover:text-white">
                  {business.phone}
                </a>
              </p>
              <p className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#00B4DB]" />
                <a href={`mailto:${business.email}`} className="hover:text-white">
                  {business.email}
                </a>
              </p>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-300">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#00B4DB]" />
                <span>{business.address}</span>
              </p>
            </div>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-slate-400 sm:px-6 lg:px-8">
            <span>© {new Date().getFullYear()} {business.company_name}. All rights reserved.</span>
            <span>{business.tagline}</span>
          </div>
        </div>
      </footer>

      {/* Product Detail Modal */}
      <Modal
        open={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        title={selectedProduct?.name ?? ''}
        subtitle={selectedProduct ? `${selectedProduct.category_name || 'Surgical Supply'} · SKU: ${selectedProduct.sku}` : ''}
        maxWidth="max-w-2xl"
      >
        {selectedProduct && (
          <div className="space-y-5">
            {selectedProduct.images[0] && (
              <div className="aspect-[16/10] overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FBFD]">
                <img
                  src={selectedProduct.images[0]}
                  alt={selectedProduct.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <StatusLabel status={selectedProduct.availability} />
              <span className="text-xs font-medium text-[#64748B]">
                Product Code: <span className="font-mono text-[#102A43]">{selectedProduct.product_code}</span> · Unit: {selectedProduct.unit}
              </span>
            </div>
            <div>
              <h4 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Description
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#102A43]">{selectedProduct.description}</p>
            </div>
            {selectedProduct.manufacturer && (
              <div>
                <h4 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  Brand / Manufacturer
                </h4>
                <p className="mt-1 text-sm text-[#102A43]">{selectedProduct.manufacturer}</p>
              </div>
            )}
            {selectedProduct.specifications && (
              <div>
                <h4 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  Specifications
                </h4>
                <p className="mt-1 text-sm leading-relaxed text-[#102A43]">{selectedProduct.specifications}</p>
              </div>
            )}
            <div className="flex flex-col-reverse gap-2.5 border-t border-[#E2E8F0] pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
              <a
                href={whatsappUrl(
                  `Hello DECCAN ENTERPRISES, I would like a wholesale quote for ${selectedProduct.name} (SKU: ${selectedProduct.sku}).`,
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 sm:min-h-0 sm:w-auto"
              >
                <MessageCircle className="h-4 w-4 text-[#00C853]" />
                Enquire on WhatsApp
              </a>
              <button
                type="button"
                onClick={() => {
                  const name = `${selectedProduct.name} (${selectedProduct.sku})`;
                  setSelectedProduct(null);
                  openQuoteWithProduct(name);
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#004c96] sm:min-h-0 sm:w-auto"
              >
                Request Quotation
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Request Quote Modal */}
      <Modal
        open={quoteModalOpen}
        onClose={() => setQuoteModalOpen(false)}
        title="Request Wholesale Quotation"
        subtitle={`Submit your requirements directly to ${business.company_name}`}
        maxWidth="max-w-xl"
      >
        {renderEnquiryFormFields()}
      </Modal>
    </div>
  );
};
