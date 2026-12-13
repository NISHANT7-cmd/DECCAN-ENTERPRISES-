import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  FolderTree,
  ImagePlus,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { adminFetch, downloadCSV, formatINR, parseCSVText } from '../../lib/api.ts';
import type { AdminProduct, ProductCategory } from '../../types/index.ts';
import { EmptyState, LoadingPanel, Modal, StatusLabel } from '../ui/SharedUI.tsx';

interface ProductsModuleProps {
  initialTab?: 'products' | 'categories';
  onNotify: (msg: string, isError?: boolean) => void;
}

export const ProductsModule: React.FC<ProductsModuleProps> = ({ initialTab = 'products', onNotify }) => {
  const [tab, setTab] = useState<'products' | 'categories'>(initialTab);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [visFilter, setVisFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminProduct | null>(null);
  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    category_id: '' as string,
    manufacturer: '',
    description: '',
    specifications: '',
    purchase_price: 0,
    selling_price: 0,
    wholesale_price: 0,
    gst_rate: 12,
    hsn_code: '',
    unit: 'Box',
    min_stock_level: 10,
    current_stock: 0,
    allow_negative_override: false,
    visibility: 'Published' as 'Published' | 'Draft' | 'Archived',
    is_featured: false,
    images: [] as string[],
  });
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catForm, setCatForm] = useState({ name: '', description: '', sort_order: 0 });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (catFilter) params.set('category_id', catFilter);
      if (visFilter) params.set('visibility', visFilter);
      const [prodRes, catRes] = await Promise.all([
        adminFetch<{ products: AdminProduct[] }>(`/api/admin/products?${params.toString()}`),
        adminFetch<{ categories: ProductCategory[] }>('/api/admin/categories'),
      ]);
      setProducts(prodRes.products);
      setCategories(catRes.categories);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load products', true);
    } finally {
      setLoading(false);
    }
  }, [search, catFilter, visFilter, onNotify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      sku: '',
      barcode: '',
      category_id: categories[0] ? String(categories[0].id) : '',
      manufacturer: '',
      description: '',
      specifications: '',
      purchase_price: 0,
      selling_price: 0,
      wholesale_price: 0,
      gst_rate: 12,
      hsn_code: '',
      unit: 'Box',
      min_stock_level: 10,
      current_stock: 0,
      allow_negative_override: false,
      visibility: 'Published',
      is_featured: false,
      images: [],
    });
    setModalOpen(true);
  };

  const openEdit = (p: AdminProduct) => {
    setEditing(p);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      category_id: p.category_id ? String(p.category_id) : '',
      manufacturer: p.manufacturer,
      description: p.description,
      specifications: p.specifications,
      purchase_price: p.purchase_price,
      selling_price: p.selling_price,
      wholesale_price: p.wholesale_price,
      gst_rate: p.gst_rate,
      hsn_code: p.hsn_code,
      unit: p.unit,
      min_stock_level: p.min_stock_level,
      current_stock: p.current_stock,
      allow_negative_override: p.allow_negative_override,
      visibility: p.visibility,
      is_featured: p.is_featured,
      images: p.images ?? [],
    });
    setModalOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(file);
      });
      const res = await adminFetch<{ url: string }>('/api/admin/upload-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      setForm((p) => ({ ...p, images: [...p.images, res.url] }));
      onNotify('Image uploaded');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Image upload failed', true);
    } finally {
      setUploadingImg(false);
      e.target.value = '';
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        category_id: form.category_id ? Number(form.category_id) : null,
      };
      if (editing) {
        await adminFetch(`/api/admin/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify('Product updated');
      } else {
        await adminFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('Product created');
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save product', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (id: number) => {
    try {
      await adminFetch(`/api/admin/products/${id}/duplicate`, { method: 'POST' });
      onNotify('Product duplicated as Draft');
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Duplicate failed', true);
    }
  };

  const handleBulkVisibility = async (visibility: 'Published' | 'Draft' | 'Archived') => {
    if (!selectedIds.length) return;
    try {
      await adminFetch('/api/admin/products/bulk-update', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds, visibility }),
      });
      onNotify(`Updated ${selectedIds.length} products to ${visibility}`);
      setSelectedIds([]);
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bulk update failed', true);
    }
  };

  const handleExportCSV = () => {
    downloadCSV(
      'deccan_products',
      ['Code', 'Name', 'SKU', 'Category', 'HSN', 'GST%', 'Purchase', 'Wholesale', 'Selling', 'Stock', 'MinStock', 'Visibility'],
      products.map((p) => [
        p.product_code,
        p.name,
        p.sku,
        p.category_name || '',
        p.hsn_code,
        p.gst_rate,
        p.purchase_price,
        p.wholesale_price,
        p.selling_price,
        p.current_stock,
        p.min_stock_level,
        p.visibility,
      ]),
    );
  };

  const handleImportCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const rows = parseCSVText(await file.text());
    try {
      const res = await adminFetch<{ imported: number; skipped: number }>('/api/admin/products/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      onNotify(`Imported ${res.imported} products (${res.skipped} skipped)`);
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Import failed', true);
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin/categories', { method: 'POST', body: JSON.stringify(catForm) });
      onNotify('Category created');
      setCatModalOpen(false);
      setCatForm({ name: '', description: '', sort_order: 0 });
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add category', true);
    }
  };

  const handleDeleteCategory = async (id: number) => {
    try {
      await adminFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
      onNotify('Category deleted');
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete category', true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#102A43] sm:text-2xl">Product & Catalogue Management</h1>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Only Published products appear on the public website. Purchase prices remain strictly private inside the CRM.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div className="flex rounded-lg border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() => setTab('products')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'products' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Products ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('categories')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'categories' ? 'bg-[#005EB8] text-white' : 'text-[#64748B]'
              }`}
            >
              Categories ({categories.length})
            </button>
          </div>

          {tab === 'products' ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#102A43]">
                <Upload className="h-3.5 w-3.5" /> Import CSV
                <input type="file" accept=".csv" onChange={handleImportCSV} className="hidden" />
              </label>
              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#102A43]"
              >
                <Download className="h-3.5 w-3.5" /> Export
              </button>
              <button
                type="button"
                onClick={openAdd}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
              >
                <Plus className="h-4 w-4" /> Add Product
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCatModalOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> Add Category
            </button>
          )}
        </div>
      </div>

      {tab === 'categories' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((cat) => (
            <div key={cat.id} className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FolderTree className="h-4 w-4 text-[#005EB8]" />
                    <h3 className="font-heading text-base font-semibold text-[#102A43]">{cat.name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(cat.id)}
                    aria-label="Delete category"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#EF4444]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#64748B]">{cat.description || 'No description'}</p>
              </div>
              <p className="mt-4 border-t border-[#E2E8F0] pt-3 text-xs font-medium text-[#64748B] tabular-nums">
                {cat.product_count ?? 0} active products · Slug: <span className="font-mono">{cat.slug}</span>
              </p>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 sm:p-4">
            <div className="relative flex-1 min-w-0 sm:min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product name, SKU, HSN code, or brand..."
                className="w-full rounded-lg border border-[#E2E8F0] py-2 pl-9 pr-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:flex sm:gap-3">
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm sm:w-auto"
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
              <select
                value={visFilter}
                onChange={(e) => setVisFilter(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm sm:w-auto"
              >
                <option value="">All Visibility</option>
                <option value="Published">Published</option>
                <option value="Draft">Draft</option>
                <option value="Archived">Archived</option>
              </select>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex w-full flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-2.5 sm:w-auto sm:border-t-0 sm:border-l sm:pt-0 sm:pl-3">
                <span className="text-xs font-semibold text-[#005EB8]">{selectedIds.length} selected:</span>
                <button type="button" onClick={() => handleBulkVisibility('Published')} className="min-h-[34px] rounded bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                  Publish
                </button>
                <button type="button" onClick={() => handleBulkVisibility('Draft')} className="min-h-[34px] rounded bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                  Draft
                </button>
                <button type="button" onClick={() => handleBulkVisibility('Archived')} className="min-h-[34px] rounded bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                  Archive
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <LoadingPanel label="Loading product catalog..." />
          ) : products.length === 0 ? (
            <EmptyState
              icon={<Package className="h-6 w-6" />}
              title="No products match filters"
              description="Add surgical products or clear your active filters."
              action={
                <button type="button" onClick={openAdd} className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">
                  Add Product
                </button>
              }
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
              {/* Mobile Card View */}
              <div className="divide-y divide-[#E2E8F0] md:hidden">
                {products.map((p) => (
                  <div key={p.id} className="space-y-3 p-4">
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id),
                          )
                        }
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                      {p.images[0] ? (
                        <img src={p.images[0]} alt={p.name} className="h-12 w-12 shrink-0 rounded-lg border border-[#E2E8F0] object-cover" />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] text-[#94A3B8]">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-heading text-sm font-semibold text-[#102A43] leading-snug">{p.name}</p>
                          <StatusLabel status={p.visibility} />
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                          {p.sku} · {p.category_name || 'Uncategorized'}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FBFD] p-2.5 text-xs">
                      <div>
                        <span className="block text-[10px] text-[#64748B]">Purchase</span>
                        <span className="font-mono font-medium tabular-nums">{formatINR(p.purchase_price)}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#64748B]">Wholesale</span>
                        <span className="font-mono font-semibold text-[#005EB8] tabular-nums">
                          {formatINR(p.wholesale_price || p.selling_price)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-[10px] text-[#64748B]">Stock ({p.gst_rate}% GST)</span>
                        <span className={`font-mono font-bold tabular-nums ${p.current_stock <= p.min_stock_level ? 'text-[#EF4444]' : 'text-[#102A43]'}`}>
                          {p.current_stock} {p.unit}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#102A43]"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicate(p.id)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#64748B]"
                      >
                        <Copy className="h-3.5 w-3.5" /> Duplicate
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Tablet & Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FBFD] text-xs font-semibold text-[#64748B]">
                    <tr>
                      <th className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.length === products.length && products.length > 0}
                          onChange={(e) => setSelectedIds(e.target.checked ? products.map((p) => p.id) : [])}
                        />
                      </th>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3">Category / HSN</th>
                      <th className="px-4 py-3 text-right">Purchase</th>
                      <th className="px-4 py-3 text-right">Wholesale</th>
                      <th className="px-4 py-3 text-right">GST</th>
                      <th className="px-4 py-3 text-right">Stock</th>
                      <th className="px-4 py-3">Visibility</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {products.map((p) => (
                      <tr key={p.id} className="hover:bg-[#F8FBFD]">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(p.id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id),
                              )
                            }
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {p.images[0] ? (
                              <img src={p.images[0]} alt={p.name} className="h-10 w-10 rounded-lg border border-[#E2E8F0] object-cover" />
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] text-[#94A3B8]">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                            <div>
                              <div className="font-semibold text-[#102A43]">{p.name}</div>
                              <div className="font-mono text-xs text-[#64748B]">{p.sku} · {p.product_code}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#64748B]">
                          <div>{p.category_name || '—'}</div>
                          {p.hsn_code && <div className="font-mono">HSN: {p.hsn_code}</div>}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatINR(p.purchase_price)}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">{formatINR(p.wholesale_price || p.selling_price)}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{p.gst_rate}%</td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                          <span className={p.current_stock <= p.min_stock_level ? 'text-[#EF4444]' : 'text-[#102A43]'}>
                            {p.current_stock} {p.unit}
                          </span>
                        </td>
                        <td className="px-4 py-3"><StatusLabel status={p.visibility} /></td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              aria-label="Edit product"
                              className="rounded-md border border-[#E2E8F0] p-1.5 text-[#64748B] hover:text-[#005EB8]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicate(p.id)}
                              aria-label="Duplicate product"
                              className="rounded-md border border-[#E2E8F0] p-1.5 text-[#64748B] hover:text-[#005EB8]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Add/Edit Product Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Product (${editing.sku})` : 'Add New Surgical Product'}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Product Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">SKU / Product Code *</label>
              <input
                type="text"
                required
                value={form.sku}
                onChange={(e) => setForm((p) => ({ ...p, sku: e.target.value.toUpperCase() }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Category</label>
              <select
                value={form.category_id}
                onChange={(e) => setForm((p) => ({ ...p, category_id: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Brand / Manufacturer</label>
              <input
                type="text"
                value={form.manufacturer}
                onChange={(e) => setForm((p) => ({ ...p, manufacturer: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">HSN Code</label>
              <input
                type="text"
                value={form.hsn_code}
                onChange={(e) => setForm((p) => ({ ...p, hsn_code: e.target.value }))}
                placeholder="e.g., 9018"
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Barcode (Optional)</label>
              <input
                type="text"
                value={form.barcode}
                onChange={(e) => setForm((p) => ({ ...p, barcode: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            <div>
              <label className="mb-1 block text-xs font-medium">Purchase Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.purchase_price}
                onChange={(e) => setForm((p) => ({ ...p, purchase_price: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Wholesale Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.wholesale_price}
                onChange={(e) => setForm((p) => ({ ...p, wholesale_price: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Selling Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.selling_price}
                onChange={(e) => setForm((p) => ({ ...p, selling_price: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">GST Rate (%)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={28}
                value={form.gst_rate}
                onChange={(e) => setForm((p) => ({ ...p, gst_rate: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            <div>
              <label className="mb-1 block text-xs font-medium">Unit</label>
              <input
                type="text"
                value={form.unit}
                onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Min Stock Alert</label>
              <input
                type="number"
                min={0}
                value={form.min_stock_level}
                onChange={(e) => setForm((p) => ({ ...p, min_stock_level: Number(e.target.value) }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
              />
            </div>
            {!editing && (
              <div>
                <label className="mb-1 block text-xs font-medium">Opening Stock</label>
                <input
                  type="number"
                  min={0}
                  value={form.current_stock}
                  onChange={(e) => setForm((p) => ({ ...p, current_stock: Number(e.target.value) }))}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm font-mono"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium">Visibility</label>
              <select
                value={form.visibility}
                onChange={(e) => setForm((p) => ({ ...p, visibility: e.target.value as 'Published' | 'Draft' | 'Archived' }))}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
              >
                <option value="Published">Published</option>
                <option value="Draft">Draft</option>
                <option value="Archived">Archived</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Specifications (Optional)</label>
            <textarea
              rows={2}
              value={form.specifications}
              onChange={(e) => setForm((p) => ({ ...p, specifications: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            />
          </div>

          {/* Product Images Upload */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-medium">Product Images</label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FBFD] px-3 py-1.5 text-xs font-medium text-[#005EB8]">
                <ImagePlus className="h-3.5 w-3.5" />
                {uploadingImg ? 'Uploading...' : 'Upload Image'}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImageUpload} className="hidden" />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              {form.images.map((url, idx) => (
                <div key={idx} className="relative h-16 w-16 overflow-hidden rounded-lg border border-[#E2E8F0]">
                  <img src={url} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }))}
                    className="absolute right-0.5 top-0.5 rounded bg-black/60 px-1 text-[10px] text-white"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.is_featured}
                onChange={(e) => setForm((p) => ({ ...p, is_featured: e.target.checked }))}
              />
              Feature on Public Homepage
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allow_negative_override}
                onChange={(e) => setForm((p) => ({ ...p, allow_negative_override: e.target.checked }))}
              />
              Allow Negative Stock Override
            </label>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-4">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#005EB8] px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Category Modal */}
      <Modal open={catModalOpen} onClose={() => setCatModalOpen(false)} title="Add Product Category" maxWidth="max-w-md">
        <form onSubmit={handleCreateCategory} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium">Category Name *</label>
            <input
              type="text"
              required
              value={catForm.name}
              onChange={(e) => setCatForm((p) => ({ ...p, name: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">Description</label>
            <textarea
              rows={2}
              value={catForm.description}
              onChange={(e) => setCatForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCatModalOpen(false)} className="rounded-lg border border-[#E2E8F0] px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-[#005EB8] px-4 py-2 text-sm font-semibold text-white">
              Create Category
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
