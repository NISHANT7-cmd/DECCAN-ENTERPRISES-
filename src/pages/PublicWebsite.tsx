import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardList,
  Compass,
  Eye,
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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#64748B]">Direct desk: {business.phone}</p>
            <button
              type="submit"
              disabled={submittingEnquiry}
              className="inline-flex items-center gap-2 rounded-lg bg-[#005EB8] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#004c96] disabled:opacity-50"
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
      <div className="flex flex-1 flex-col p-5">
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
        <div className="mt-4 flex items-center justify-between border-t border-[#E2E8F0] pt-4">
          <StatusLabel status={product.availability} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedProduct(product)}
              className="rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43] hover:bg-[#F8FBFD]"
            >
              Details
            </button>
            <button
              type="button"
              onClick={() => openQuoteWithProduct(`${product.name} (${product.sku})`)}
              className="rounded-lg bg-[#005EB8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#004c96]"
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
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigatePage('home')}
            className="shrink-0 text-left focus:outline-none"
          >
            <DeccanLogo variant="color" compact />
          </button>

          <nav className="hidden md:flex items-center gap-7">
            {navItems.map((item) => {
              const isActive = activePage === item.page;
              return (
                <button
                  key={item.page}
                  type="button"
                  onClick={() => navigatePage(item.page)}
                  className={`whitespace-nowrap shrink-0 text-sm font-medium transition-colors border-b-2 py-1 ${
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

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => openQuoteWithProduct()}
              className="hidden sm:inline-flex items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#004c96] whitespace-nowrap shrink-0"
            >
              Request Quote
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] p-2 text-[#102A43] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-[#E2E8F0] bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1">
              {navItems.map((item) => (
                <button
                  key={item.page}
                  type="button"
                  onClick={() => navigatePage(item.page)}
                  className={`rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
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
                className="mt-2 rounded-lg bg-[#005EB8] px-4 py-2.5 text-center text-sm font-semibold text-white"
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
            {/* Hero Split Section */}
            <section className="border-b border-[#E2E8F0] bg-white">
              <div className="mx-auto grid max-w-7xl items-stretch gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:py-16 lg:px-8">
                <div className="flex flex-col justify-center lg:col-span-6">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#005EB8]">
                    {website?.hero_badge || 'Chhatrapati Sambhajinagar · Surgical Products Wholesaler'}
                  </p>
                  <h1 className="mt-3 font-heading text-3xl font-bold leading-[1.15] tracking-tight text-[#102A43] sm:text-5xl [text-wrap:balance]">
                    {website?.hero_headline || business.tagline}
                  </h1>
                  <p className="mt-4 max-w-xl text-base leading-relaxed text-[#64748B]">
                    {website?.hero_subheadline}
                  </p>

                  {/* Regional & Rating Trust Signals (placed in Hero per design contract) */}
                  <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[#102A43]">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                      <span className="tabular-nums">{website?.google_rating || '5.0'} / 5</span>
                      <span className="font-normal text-[#64748B]">
                        ({website?.google_review_count || '12'} Google Reviews)
                      </span>
                    </span>
                    <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                    <span className="font-medium text-[#64748B]">{business.marathi_name}</span>
                    <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                    <span className="font-medium text-[#64748B]">Maharashtra B2B Supply</span>
                  </div>

                  <div className="mt-8 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openQuoteWithProduct()}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#005EB8] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#004c96]"
                    >
                      Request Wholesale Quote
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigatePage('products')}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-5 py-3 text-sm font-semibold text-[#102A43] transition-colors hover:bg-[#F8FBFD]"
                    >
                      Browse Catalogue
                    </button>
                    <a
                      href={whatsappUrl('Hello DECCAN ENTERPRISES, I would like to enquire about wholesale surgical supplies.')}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-4 w-4 text-[#00C853]" />
                      WhatsApp
                    </a>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="h-full min-h-[280px] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FBFD]">
                    <img
                      src="/src/assets/images/hero_surgical_supply_1797073156184.jpg"
                      alt="DECCAN ENTERPRISES sterile surgical instruments and wholesale hospital supply suite"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              </div>

              {/* Brand Identity Presentation Strip: Mission · Vision · Values */}
              <div className="bg-gradient-to-r from-[#005EB8] via-[#0077C8] to-[#0099CC] text-white">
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
              </div>
            </section>

            {/* Product Categories */}
            <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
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
              <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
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
            <section className="border-t border-[#E2E8F0] bg-white py-14">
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

                <div className="mt-8 grid gap-6 md:grid-cols-3">
                  {testimonials.map((rev, idx) => (
                    <div key={idx} className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FBFD] p-6">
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
            <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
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
            <div className="mt-6 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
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
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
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
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#E2E8F0] pt-4">
              <a
                href={whatsappUrl(
                  `Hello DECCAN ENTERPRISES, I would like a wholesale quote for ${selectedProduct.name} (SKU: ${selectedProduct.sku}).`,
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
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
                className="inline-flex items-center gap-2 rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#004c96]"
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
