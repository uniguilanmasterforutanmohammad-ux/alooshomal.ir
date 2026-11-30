'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';

import { BusinessPanelNav } from '@/components/business/BusinessPanelNav';
import { ManagementNudge } from '@/components/business/ManagementNudge';
import {
  ApiError,
  api,
  type RetailAiImportEstimate,
  type RetailAiImportResult,
  type RetailProduct,
  type RetailProductMeta,
  type UploadResult,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBusinessWorkspace } from '@/lib/business-modules';
import { useFeatures } from '@/lib/features';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

/** Mirrors `RETAIL_PRODUCT_UNITS` on the API so the dropdown stays in sync. */
const PRODUCT_UNITS = [
  'عدد',
  'کیلوگرم',
  'گرم',
  'لیتر',
  'میلی‌لیتر',
  'بسته',
  'جعبه',
  'کارتن',
  'متر',
  'متر مربع',
  'دستگاه',
  'خدمت',
] as const;

type SellerStatus = 'DRAFT' | 'PENDING_REVIEW' | 'ARCHIVED';

const STATUS_META: Record<
  RetailProduct['status'],
  { label: string; className: string }
> = {
  DRAFT: { label: 'پیش‌نویس', className: 'bg-amber-50 text-amber-700' },
  PENDING_REVIEW: {
    label: 'در انتظار تأیید',
    className: 'bg-sky-50 text-sky-700',
  },
  PUBLISHED: {
    label: 'منتشرشده',
    className: 'bg-emerald-50 text-emerald-700',
  },
  REJECTED: { label: 'رد شده', className: 'bg-red-50 text-red-700' },
  ARCHIVED: { label: 'بایگانی', className: 'bg-neutral-100 text-neutral-600' },
};

const field =
  'w-full rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-surface)] px-3 py-2 text-sm text-ink outline-none focus:border-brand';

interface FormState {
  title: string;
  brand: string;
  description: string;
  categoryId: string;
  price: string;
  compareAtPrice: string;
  costPrice: string;
  stock: string;
  lowStockThreshold: string;
  unit: string;
  specs: Array<{ name: string; value: string }>;
  images: string[];
}

const emptyForm: FormState = {
  title: '',
  brand: '',
  description: '',
  categoryId: '',
  price: '0',
  compareAtPrice: '',
  costPrice: '0',
  stock: '0',
  lowStockThreshold: '0',
  unit: 'عدد',
  specs: [],
  images: [],
};

function formatToman(value: number): string {
  return value.toLocaleString('fa-IR');
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Group a money string in threes for the input: 1200000 → «1,200,000». */
function groupDigits(value: string): string {
  const latin = value.replace(/[۰-۹]/g, (digit) =>
    String(FA_DIGITS.indexOf(digit)),
  );
  const digits = latin.replace(/[^\d]/g, '');
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Turn a grouped money string back into a number for the API. */
function ungroupDigits(value: string): number {
  const latin = value.replace(/[۰-۹]/g, (digit) =>
    String(FA_DIGITS.indexOf(digit)),
  );
  return Number(latin.replace(/[^\d]/g, '')) || 0;
}

export default function ProductsPage() {
  const router = useRouter();
  const { token, hydrated } = useAuth();
  const features = useFeatures();
  const enabled = hydrated && Boolean(token);
  const { workspace } = useBusinessWorkspace(enabled);

  const [items, setItems] = useState<RetailProduct[]>([]);
  const [meta, setMeta] = useState<RetailProductMeta | null>(null);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [moduleDisabled, setModuleDisabled] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<RetailProduct | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState<SellerStatus | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const [showAi, setShowAi] = useState(false);
  const [aiUrl, setAiUrl] = useState('');
  const [aiCategoryId, setAiCategoryId] = useState('');
  const [aiEstimate, setAiEstimate] = useState<RetailAiImportEstimate | null>(
    null,
  );
  const [aiBusy, setAiBusy] = useState<'estimate' | 'import' | null>(null);
  const [aiResult, setAiResult] = useState<RetailAiImportResult | null>(null);
  const aiImportVisible = features.isFeatureVisible('featureRetailAiImport');

  const load = useCallback(async () => {
    setModuleDisabled(false);
    setLoading(true);
    try {
      const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      setItems(await api.get<RetailProduct[]>(`/retail/products${query}`));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'MODULE_DISABLED') {
        setModuleDisabled(true);
        setItems([]);
      }
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    if (hydrated && !token) {
      router.replace('/login?next=/dashboard/business/products');
      return;
    }
    if (enabled) void load();
  }, [hydrated, token, router, enabled, load]);

  useEffect(() => {
    if (!enabled) return;
    api
      .get<RetailProductMeta>('/retail/products/meta')
      .then(setMeta)
      .catch((error) => {
        if (error instanceof ApiError && error.code === 'MODULE_DISABLED') {
          setModuleDisabled(true);
        }
      });
  }, [enabled]);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm, categoryId: meta?.categories[0]?.id ?? '' });
    setShowForm(true);
  }

  function openEdit(product: RetailProduct) {
    setEditing(product);
    setForm({
      title: product.title,
      brand: product.brand ?? '',
      description: product.description ?? '',
      categoryId: product.categoryId ?? '',
      price: groupDigits(String(product.price)),
      compareAtPrice: product.compareAtPrice
        ? groupDigits(String(product.compareAtPrice))
        : '',
      costPrice: groupDigits(String(product.costPrice)),
      stock: String(product.stock),
      lowStockThreshold: String(product.lowStockThreshold),
      unit: product.unit,
      specs: (product.specs ?? []).map((spec) => ({
        name: spec.name,
        value: spec.value,
      })),
      images: [
        ...(product.imageUrl ? [product.imageUrl] : []),
        ...product.gallery.filter((url) => url !== product.imageUrl),
      ],
    });
    setShowForm(true);
  }

  async function uploadFiles(files: FileList | File[]) {
    if (!meta) return;
    const list = Array.from(files).filter((file) =>
      file.type.startsWith('image/'),
    );
    if (list.length === 0) return;
    const remaining = meta.maxImages - form.images.length;
    if (remaining <= 0) {
      toast.error(`حداکثر ${meta.maxImages} تصویر مجاز است.`);
      return;
    }
    const accepted = list.slice(0, remaining);
    if (list.length > remaining) {
      toast.error(`فقط ${remaining} تصویر دیگر قابل افزودن است.`);
    }
    for (const file of accepted) {
      if (file.size > meta.maxImageKb * 1024) {
        toast.error(
          `حجم «${file.name}» بیش از ${formatToman(meta.maxImageKb)} کیلوبایت است.`,
        );
        continue;
      }
      setUploading((count) => count + 1);
      try {
        const body = new FormData();
        body.append('file', file);
        const result = await api.upload<UploadResult>(
          '/retail/products/uploads',
          body,
        );
        setForm((prev) => ({ ...prev, images: [...prev.images, result.url] }));
      } catch {
        // API client already surfaced the error
      } finally {
        setUploading((count) => count - 1);
      }
    }
  }

  function removeImage(index: number) {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, position) => position !== index),
    }));
  }

  function moveImage(index: number, delta: number) {
    setForm((prev) => {
      const next = [...prev.images];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, images: next };
    });
  }

  async function save(status: SellerStatus) {
    if (!form.title.trim()) {
      toast.error('نام محصول را وارد کنید.');
      return;
    }
    if (!form.categoryId) {
      toast.error('دسته‌بندی محصول را انتخاب کنید.');
      return;
    }
    setSaving(status);
    const payload = {
      title: form.title.trim(),
      brand: form.brand.trim() || undefined,
      description: form.description.trim() || undefined,
      categoryId: form.categoryId,
      price: ungroupDigits(form.price),
      compareAtPrice: form.compareAtPrice
        ? ungroupDigits(form.compareAtPrice)
        : undefined,
      costPrice: ungroupDigits(form.costPrice),
      stock: Number(form.stock) || 0,
      lowStockThreshold: Number(form.lowStockThreshold) || 0,
      unit: form.unit,
      specs: form.specs
        .map((spec) => ({
          name: spec.name.trim(),
          value: spec.value.trim(),
        }))
        .filter((spec) => spec.name && spec.value),
      imageUrl: form.images[0],
      gallery: form.images,
      status,
    };
    try {
      if (editing) {
        await api.patch(`/retail/products/${editing.id}`, payload);
      } else {
        await api.post('/retail/products', payload);
      }
      toast.success(
        status === 'PENDING_REVIEW'
          ? 'محصول برای تأیید مدیر ارسال شد'
          : status === 'ARCHIVED'
            ? 'محصول بایگانی شد'
            : 'پیش‌نویس محصول ذخیره شد',
      );
      setShowForm(false);
      setEditing(null);
      await load();
    } catch {
      // API client already surfaced the error
    } finally {
      setSaving(null);
    }
  }

  async function remove(product: RetailProduct) {
    if (!window.confirm(`محصول «${product.title}» حذف شود؟`)) return;
    await api.delete(`/retail/products/${product.id}`);
    await load();
    toast.success('محصول حذف شد');
  }

  function openAi() {
    setAiUrl('');
    setAiEstimate(null);
    setAiResult(null);
    setAiCategoryId(meta?.categories[0]?.id ?? '');
    setShowAi(true);
  }

  async function estimateAi() {
    const url = aiUrl.trim();
    if (!url) {
      toast.error('لینک محصول دیجی‌کالا را وارد کنید.');
      return;
    }
    setAiBusy('estimate');
    setAiResult(null);
    try {
      const result = await api.post<RetailAiImportEstimate>(
        '/retail/products/ai-import/estimate',
        { url },
      );
      setAiEstimate(result);
    } catch {
      // API client already surfaced the error
    } finally {
      setAiBusy(null);
    }
  }

  async function runAiImport() {
    if (!aiEstimate) return;
    if (!aiCategoryId) {
      toast.error('دسته‌بندی محصول را انتخاب کنید.');
      return;
    }
    setAiBusy('import');
    try {
      const result = await api.post<RetailAiImportResult>(
        '/retail/products/ai-import',
        { url: aiEstimate.url, categoryId: aiCategoryId },
      );
      setAiResult(result);
      setAiEstimate(null);
      toast.success('محصول با هوش مصنوعی ساخته شد');
      await load();
    } catch {
      // API client already surfaced the error
    } finally {
      setAiBusy(null);
    }
  }

  const canAddImages = meta ? form.images.length < meta.maxImages : false;

  if (moduleDisabled) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">محصولات فروشگاه</h1>
          <p className="mt-1 text-sm text-muted">
            برای ثبت و مدیریت محصولات، ابتدا بسته‌ی مدیریت فروشگاه را فعال کنید.
          </p>
        </div>

        {workspace ? <BusinessPanelNav modules={workspace.modules} /> : null}

        <div className="indeed-panel flex flex-col items-start gap-3 p-6">
          <div className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <Sparkles className="size-5 text-brand" aria-hidden />
            ماژول «کاتالوگ محصولات» فعال نیست
          </div>
          <p className="text-sm leading-7 text-muted">
            برای این کسب‌وکار هنوز بسته‌ی مدیریت فروشگاه خریداری یا فعال نشده
            است. با خرید بسته‌ی متناسب با دسته‌بندی کسب‌وکار، ماژول محصولات،
            سفارش‌ها و گزارش‌های فروشگاه فعال می‌شود.
          </p>
          <Link
            href="/dashboard/business/overview"
            className="indeed-btn indeed-btn-primary"
          >
            خرید و فعال‌سازی بسته‌ی مدیریت فروشگاه
          </Link>
        </div>

        <ManagementNudge />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">محصولات فروشگاه</h1>
          <p className="mt-1 text-sm text-muted">
            محصول پس از ثبت، برای تأیید مدیر ارسال می‌شود و پس از تأیید در ویترین
            عمومی فروشگاه نمایش داده خواهد شد.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/business/shop-settings" className="indeed-btn">
            تنظیمات فروشگاه
          </Link>
          <Link href="/shop" className="indeed-btn">
            دایرکتوری عمومی
          </Link>
          {aiImportVisible ? (
            <button
              type="button"
              onClick={openAi}
              className="indeed-btn"
            >
              <Sparkles className="size-4" aria-hidden />
              ورود خودکار محصول از دیجی‌کالا
            </button>
          ) : null}
          <button
            type="button"
            onClick={openCreate}
            className="indeed-btn indeed-btn-primary"
          >
            <Plus className="size-4" aria-hidden />
            محصول جدید
          </button>
        </div>
      </div>

      {workspace ? <BusinessPanelNav modules={workspace.modules} /> : null}

      {showAi ? (
        <div className="indeed-panel flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                <Sparkles className="size-5 text-brand" aria-hidden />
                ورود خودکار محصول از دیجی‌کالا
              </h2>
              <p className="mt-1 text-xs leading-6 text-muted">
                لینک صفحه‌ی محصول را در دیجی‌کالا بچسبانید. ابتدا برآورد
                توکن و هزینه نمایش داده می‌شود و پس از تأیید شما، محصول با
                هوش مصنوعی ساخته می‌شود.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAi(false);
                setAiEstimate(null);
                setAiResult(null);
              }}
              className="rounded-full p-1 text-muted hover:bg-[var(--vintage-paper)]"
              aria-label="بستن"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>

          <label className="flex flex-col gap-1 text-xs font-bold text-muted">
            لینک محصول دیجی‌کالا
            <input
              className={field}
              dir="ltr"
              value={aiUrl}
              onChange={(event) => {
                setAiUrl(event.target.value);
                setAiEstimate(null);
              }}
              placeholder="https://www.digikala.com/product/dkp-..."
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-bold text-muted">
            دسته‌بندی محصول
            <select
              className={field}
              value={aiCategoryId}
              onChange={(event) => setAiCategoryId(event.target.value)}
            >
              <option value="">انتخاب دسته‌بندی…</option>
              {(meta?.categories ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>

          {aiEstimate ? (
            <div className="rounded-xl border border-[var(--vintage-border)] bg-[var(--vintage-paper)] p-4 text-sm">
              {aiEstimate.sourceTitle ? (
                <p className="mb-2 font-bold text-ink">
                  {aiEstimate.sourceTitle}
                </p>
              ) : null}
              <div className="grid gap-2 text-xs text-muted sm:grid-cols-3">
                <span>
                  توکن برآوردی:{' '}
                  <b className="text-ink">
                    {formatToman(aiEstimate.estimatedTokens)}
                  </b>
                </span>
                <span>
                  نرخ هر ۱۰۰۰ توکن:{' '}
                  <b className="text-ink">
                    {formatToman(aiEstimate.pricePer1k)} تومان
                  </b>
                </span>
                <span>
                  هزینه‌ی برآوردی:{' '}
                  <b className="text-brand">
                    {formatToman(aiEstimate.price)} تومان
                  </b>
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-muted">
                مبلغ برآوردی از کیف پول شما کسر می‌شود؛ هزینه‌ی نهایی بر اساس
                توکن مصرف‌شده‌ی واقعی محاسبه و در گزارش پرداخت‌ها ثبت می‌شود.
              </p>
            </div>
          ) : null}

          {aiResult ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <p className="font-bold">محصول «{aiResult.product.title}» ساخته شد.</p>
              <p className="mt-1 text-xs">
                توکن مصرف‌شده: {formatToman(aiResult.usage.totalTokens)} (ورودی{' '}
                {formatToman(aiResult.usage.promptTokens)} + خروجی{' '}
                {formatToman(aiResult.usage.completionTokens)}) • هزینه:{' '}
                {formatToman(aiResult.cost)} تومان
              </p>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--vintage-border)] pt-4">
            <button
              type="button"
              onClick={() => void estimateAi()}
              disabled={aiBusy !== null}
              className="indeed-btn disabled:opacity-50"
            >
              {aiBusy === 'estimate' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Search className="size-4" aria-hidden />
              )}
              برآورد هزینه
            </button>
            <button
              type="button"
              onClick={() => void runAiImport()}
              disabled={aiBusy !== null || !aiEstimate}
              className="indeed-btn indeed-btn-primary disabled:opacity-50"
            >
              {aiBusy === 'import' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="size-4" aria-hidden />
              )}
              پرداخت و ایمپورت
            </button>
            <span className="text-[11px] text-muted">
              هر ایمپورت هزینه‌ی جداگانه دارد و بر اساس توکن مصرفی محاسبه می‌شود.
            </span>
          </div>
        </div>
      ) : null}

      {showForm ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save('DRAFT');
          }}
          className="indeed-panel flex flex-col gap-5 p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-ink">
              {editing ? 'ویرایش محصول' : 'ثبت محصول جدید'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
              }}
              className="rounded-full p-1 text-muted hover:bg-[var(--vintage-paper)]"
              aria-label="بستن"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>

          {editing?.status === 'REJECTED' && editing.rejectionReason ? (
            <p className="rounded-lg bg-red-50 p-3 text-xs leading-6 text-red-700">
              دلیل رد شدن: {editing.rejectionReason}
            </p>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-bold text-muted md:col-span-2">
              نام محصول
              <input
                className={field}
                value={form.title}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, title: event.target.value }))
                }
                placeholder="مثلاً زعفران سرگل ۵ گرمی"
                maxLength={160}
                required
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              برند
              <input
                className={field}
                value={form.brand}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, brand: event.target.value }))
                }
                placeholder="مثلاً ناریکو (اختیاری)"
                maxLength={120}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              دسته‌بندی
              <select
                className={field}
                value={form.categoryId}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    categoryId: event.target.value,
                  }))
                }
                required
              >
                <option value="">انتخاب دسته‌بندی…</option>
                {(meta?.categories ?? []).map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
              <span className="font-normal text-[10px] text-muted">
                دسته‌بندی‌ها توسط مدیر سامانه مدیریت می‌شوند؛ فقط یکی را انتخاب
                کنید.
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              کد کالا (SKU)
              <input
                className={`${field} cursor-not-allowed bg-[var(--vintage-paper)] text-muted`}
                value={editing?.sku ?? 'به‌صورت خودکار توسط سیستم تولید می‌شود'}
                readOnly
                dir="ltr"
              />
              <span className="font-normal text-[10px] text-muted">
                کد کالا برای هر محصول به‌طور سیستمی و یکتا ساخته می‌شود.
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              واحد فروش
              <select
                className={field}
                value={form.unit}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, unit: event.target.value }))
                }
              >
                {PRODUCT_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
              <span className="font-normal text-[10px] text-muted">
                واحدی که محصول با آن به فروش می‌رسد (مثلاً عدد، کیلوگرم).
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              قیمت فروش (تومان)
              <input
                className={field}
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={form.price}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    price: groupDigits(event.target.value),
                  }))
                }
              />
              <span className="font-normal text-[10px] text-muted">
                مبلغی که مشتری پرداخت می‌کند.
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              قیمت قبل از تخفیف (تومان)
              <input
                className={field}
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={form.compareAtPrice}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    compareAtPrice: groupDigits(event.target.value),
                  }))
                }
                placeholder="اختیاری"
              />
              <span className="font-normal text-[10px] text-muted">
                اگر از قیمت فروش بیشتر باشد، به‌عنوان قیمت خط‌خورده و درصد تخفیف
                نمایش داده می‌شود.
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              بهای خرید (تومان)
              <input
                className={field}
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={form.costPrice}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    costPrice: groupDigits(event.target.value),
                  }))
                }
              />
              <span className="font-normal text-[10px] text-muted">
                فقط برای محاسبه‌ی سود شما استفاده می‌شود و به مشتری نمایش داده
                نمی‌شود.
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              موجودی
              <input
                className={field}
                type="number"
                min={0}
                value={form.stock}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, stock: event.target.value }))
                }
              />
              <span className="font-normal text-[10px] text-muted">
                تعداد موجود در انبار؛ صفر یعنی ناموجود.
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              آستانه‌ی هشدار موجودی کم
              <input
                className={field}
                type="number"
                min={0}
                value={form.lowStockThreshold}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    lowStockThreshold: event.target.value,
                  }))
                }
              />
              <span className="font-normal text-[10px] text-muted">
                وقتی موجودی به این عدد برسد، هشدار «موجودی کم» نمایش داده می‌شود.
              </span>
            </label>

            <label className="flex flex-col gap-1 text-xs font-bold text-muted md:col-span-2">
              توضیحات محصول
              <textarea
                className={field}
                rows={4}
                value={form.description}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    description: event.target.value,
                  }))
                }
                placeholder="ویژگی‌ها، جنس، ابعاد و هر توضیح مفید دیگر…"
                maxLength={5000}
              />
            </label>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-muted">مشخصات فنی</span>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    specs: [...prev.specs, { name: '', value: '' }],
                  }))
                }
                className="indeed-btn py-1 text-[11px]"
              >
                <Plus className="size-3" aria-hidden /> افزودن مشخصه
              </button>
            </div>
            {form.specs.length === 0 ? (
              <p className="text-[11px] text-muted">
                مشخصات فنی (مثل ابعاد، وزن، جنس) را اضافه کنید تا در صفحه‌ی
                محصول به‌صورت جدول نمایش داده شود.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {form.specs.map((spec, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-2"
                  >
                    <input
                      className={field}
                      placeholder="عنوان (مثلاً ابعاد)"
                      value={spec.name}
                      maxLength={80}
                      onChange={(event) =>
                        setForm((prev) => ({
                          ...prev,
                          specs: prev.specs.map((row, position) =>
                            position === index
                              ? { ...row, name: event.target.value }
                              : row,
                          ),
                        }))
                      }
                    />
                    <input
                      className={field}
                      placeholder="مقدار (مثلاً ۳۰×۳۰ سانتی‌متر)"
                      value={spec.value}
                      maxLength={300}
                      onChange={(event) =>
                        setForm((prev) => ({
                          ...prev,
                          specs: prev.specs.map((row, position) =>
                            position === index
                              ? { ...row, value: event.target.value }
                              : row,
                          ),
                        }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          specs: prev.specs.filter(
                            (_, position) => position !== index,
                          ),
                        }))
                      }
                      className="rounded-lg border border-[var(--vintage-border)] p-2 text-red-600"
                      aria-label="حذف مشخصه"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-muted">
                تصاویر محصول
              </span>
              <span className="text-[10px] text-muted">
                حداکثر {formatToman(meta?.maxImages ?? 0)} تصویر • هر تصویر تا{' '}
                {formatToman(meta?.maxImageKb ?? 0)} کیلوبایت
              </span>
            </div>
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (event.dataTransfer.files.length > 0) {
                  void uploadFiles(event.dataTransfer.files);
                }
              }}
              className={cn(
                'flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center text-xs transition',
                dragging
                  ? 'border-brand bg-brand-light text-brand'
                  : 'border-[var(--vintage-border)] text-muted',
              )}
            >
              <UploadCloud className="size-6" aria-hidden />
              <p>تصاویر را اینجا رها کنید یا انتخاب کنید (چندتایی مجاز است)</p>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={!canAddImages || uploading > 0}
                className="indeed-btn py-1.5 text-xs disabled:opacity-50"
              >
                {uploading > 0 ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    در حال آپلود…
                  </>
                ) : (
                  <>
                    <ImagePlus className="size-3.5" aria-hidden />
                    انتخاب تصویر
                  </>
                )}
              </button>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                  if (event.target.files) void uploadFiles(event.target.files);
                  event.target.value = '';
                }}
              />
            </div>
            {form.images.length > 0 ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {form.images.map((url, index) => (
                  <div
                    key={`${url}-${index}`}
                    className="group relative overflow-hidden rounded-lg border border-[var(--vintage-border)]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt=""
                      className="aspect-square w-full object-cover"
                    />
                    {index === 0 ? (
                      <span className="absolute start-1 top-1 rounded bg-brand px-1.5 py-0.5 text-[9px] font-bold text-white">
                        اصلی
                      </span>
                    ) : null}
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/50 px-1 py-0.5 opacity-0 transition group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => moveImage(index, -1)}
                        disabled={index === 0}
                        className="text-[10px] text-white disabled:opacity-30"
                        aria-label="جابجایی به چپ"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        onClick={() => removeImage(index)}
                        className="text-white"
                        aria-label="حذف تصویر"
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveImage(index, 1)}
                        disabled={index === form.images.length - 1}
                        className="text-[10px] text-white disabled:opacity-30"
                        aria-label="جابجایی به راست"
                      >
                        ›
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--vintage-border)] pt-4">
            <button
              type="submit"
              disabled={saving !== null}
              className="indeed-btn indeed-btn-primary disabled:opacity-50"
            >
              {saving === 'DRAFT' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : null}
              ذخیره پیش‌نویس
            </button>
            <button
              type="button"
              onClick={() => void save('PENDING_REVIEW')}
              disabled={saving !== null}
              className="indeed-btn disabled:opacity-50"
            >
              {saving === 'PENDING_REVIEW' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4" aria-hidden />
              )}
              ارسال برای تأیید
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
              }}
              className="indeed-btn"
            >
              انصراف
            </button>
            <span className="text-[11px] text-muted">
              انتشار در ویترین فقط پس از تأیید مدیر انجام می‌شود.
            </span>
          </div>
        </form>
      ) : null}

      <div className="relative">
        <Search
          className="pointer-events-none absolute end-3 top-2.5 size-4 text-muted"
          aria-hidden
        />
        <input
          className={field}
          placeholder="جستجوی نام، کد کالا یا دسته…"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
      </div>

      {loading ? (
        <p className="text-sm text-muted">در حال بارگذاری…</p>
      ) : items.length === 0 ? (
        <div className="indeed-panel p-8 text-center text-sm text-muted">
          هنوز محصولی ثبت نشده است.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((product) => {
            const status = STATUS_META[product.status];
            const discount =
              product.compareAtPrice && product.compareAtPrice > product.price
                ? Math.round(
                    ((product.compareAtPrice - product.price) /
                      product.compareAtPrice) *
                      100,
                  )
                : 0;
            return (
              <article
                key={product.id}
                className="indeed-panel flex flex-col overflow-hidden"
              >
                <div className="relative aspect-[4/3] w-full bg-[var(--vintage-paper)]">
                  {product.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={product.imageUrl}
                      alt={product.title}
                      className="size-full object-cover"
                    />
                  ) : (
                    <span className="flex size-full items-center justify-center text-xs text-muted">
                      بدون عکس
                    </span>
                  )}
                  <span
                    className={cn(
                      'absolute end-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold',
                      status.className,
                    )}
                  >
                    {status.label}
                  </span>
                  {discount > 0 ? (
                    <span className="absolute start-2 top-2 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      {formatToman(discount)}٪
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-3">
                  <h3 className="line-clamp-2 text-sm font-extrabold text-ink">
                    {product.title}
                  </h3>
                  <p className="text-[11px] text-muted">
                    {product.category ?? 'بدون دسته'}
                    {product.sku ? ` • ${product.sku}` : ''}
                  </p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-sm font-bold text-brand">
                      {formatToman(product.price)} تومان
                    </span>
                    {discount > 0 ? (
                      <span className="text-[11px] text-muted line-through">
                        {formatToman(product.compareAtPrice ?? 0)}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-muted">
                    موجودی: {formatToman(product.stock)} {product.unit}
                  </p>
                  {product.status === 'REJECTED' && product.rejectionReason ? (
                    <p className="rounded bg-red-50 px-2 py-1 text-[10px] text-red-700">
                      دلیل رد: {product.rejectionReason}
                    </p>
                  ) : null}
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => openEdit(product)}
                      className="indeed-btn py-1 text-[11px]"
                    >
                      <Pencil className="size-3" aria-hidden /> ویرایش
                    </button>
                    {product.status === 'PUBLISHED' ? (
                      <a
                        href={`/shop/${workspace?.publicSlug ?? ''}/p/${product.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="indeed-btn py-1 text-[11px]"
                      >
                        <BadgeCheck className="size-3" aria-hidden /> مشاهده
                      </a>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void remove(product)}
                      className="indeed-btn py-1 text-[11px] text-red-600"
                    >
                      <Trash2 className="size-3" aria-hidden /> حذف
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
