'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Store,
  X,
} from 'lucide-react';

import { api, type AdminRetailProduct } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'پیش‌نویس',
  PENDING_REVIEW: 'در انتظار تأیید',
  PUBLISHED: 'منتشرشده',
  REJECTED: 'ردشده',
  ARCHIVED: 'بایگانی',
};

const STATUS_CLASS: Record<string, string> = {
  DRAFT: 'bg-amber-50 text-amber-700',
  PENDING_REVIEW: 'bg-sky-50 text-sky-700',
  PUBLISHED: 'bg-emerald-50 text-emerald-700',
  REJECTED: 'bg-red-50 text-red-700',
  ARCHIVED: 'bg-neutral-100 text-neutral-600',
};

const FILTERS: Array<{ key: string; label: string }> = [
  { key: 'PENDING_REVIEW', label: 'در انتظار تأیید' },
  { key: 'PUBLISHED', label: 'منتشرشده' },
  { key: 'REJECTED', label: 'ردشده' },
  { key: '', label: 'همه' },
];

function faPrice(value: number): string {
  return `${value.toLocaleString('fa-IR')} تومان`;
}

function faDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('fa-IR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-dashed border-[var(--vintage-border)] py-1.5 text-xs last:border-0">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="text-left font-bold text-ink">{value}</span>
    </div>
  );
}

/**
 * Dedicated admin queue for products submitted by shop-management businesses.
 * The seller submits a product from the shop panel and it lands in
 * `PENDING_REVIEW`; no notification is sent to the admin, so this section is
 * the single place to review and publish/reject them. Clicking a row opens the
 * full product details.
 */
export function AdminRetailProducts() {
  const [items, setItems] = useState<AdminRetailProduct[]>([]);
  const [status, setStatus] = useState('PENDING_REVIEW');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminRetailProduct | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (q.trim()) params.set('q', q.trim());
      const query = params.toString();
      setItems(
        await api.get<AdminRetailProduct[]>(
          `/admin/retail/products${query ? `?${query}` : ''}`,
        ),
      );
    } catch {
      // API client already surfaced the error
    } finally {
      setLoading(false);
    }
  }, [status, q]);

  useEffect(() => {
    void load();
  }, [load]);

  async function review(product: AdminRetailProduct, approve: boolean) {
    setBusy(`review:${product.id}`);
    try {
      await api.patch(`/admin/retail/products/${product.id}/review`, {
        approve,
        reason: approve ? undefined : rejectReason.trim() || undefined,
      });
      toast.success(approve ? 'محصول تأیید و منتشر شد' : 'محصول رد شد');
      setSelected(null);
      setRejecting(false);
      setRejectReason('');
      await load();
    } catch {
      // handled
    } finally {
      setBusy(null);
    }
  }

  if (selected) {
    const product = selected;
    const gallery =
      product.gallery?.length > 0
        ? product.gallery
        : product.imageUrl
          ? [product.imageUrl]
          : [];
    const canReview = product.status === 'PENDING_REVIEW';
    return (
      <div className="flex flex-col gap-4">
        <button
          type="button"
          onClick={() => {
            setSelected(null);
            setRejecting(false);
            setRejectReason('');
          }}
          className="indeed-btn w-fit py-1.5 text-xs"
        >
          <ArrowRight className="size-3.5" aria-hidden />
          بازگشت به فهرست
        </button>

        <section className="indeed-panel p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
                <Package className="size-5" aria-hidden />
              </span>
              <div>
                <h3 className="text-base font-extrabold text-ink">
                  {product.title}
                </h3>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                  <span className="inline-flex items-center gap-1">
                    <Store className="size-3" aria-hidden />
                    {product.workspace?.name ?? '—'}
                  </span>
                  <span>
                    دسته:{' '}
                    {product.categoryRef?.name ?? product.category ?? '—'}
                  </span>
                  {product.sku ? <span>کد کالا: {product.sku}</span> : null}
                </p>
              </div>
            </div>
            <span
              className={cn(
                'rounded-full px-2.5 py-1 text-[11px] font-bold',
                STATUS_CLASS[product.status] ?? 'bg-neutral-100 text-neutral-600',
              )}
            >
              {STATUS_LABELS[product.status] ?? product.status}
            </span>
          </div>

          {gallery.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {gallery.map((src, index) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${src}-${index}`}
                  src={src}
                  alt={`${product.title} ${index + 1}`}
                  className="size-24 rounded-lg border border-[var(--vintage-border)] object-cover"
                />
              ))}
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted">این محصول تصویری ندارد.</p>
          )}

          {product.description ? (
            <p className="mt-4 whitespace-pre-line text-xs leading-6 text-ink">
              {product.description}
            </p>
          ) : null}

          <div className="mt-4 grid gap-x-6 sm:grid-cols-2">
            <div>
              <DetailRow label="قیمت فروش" value={faPrice(product.price)} />
              <DetailRow
                label="قیمت قبل از تخفیف"
                value={
                  product.compareAtPrice
                    ? faPrice(product.compareAtPrice)
                    : '—'
                }
              />
              <DetailRow label="بهای خرید" value={faPrice(product.costPrice)} />
              <DetailRow
                label="موجودی"
                value={`${product.stock.toLocaleString('fa-IR')} ${product.unit}`}
              />
              <DetailRow
                label="آستانه‌ی هشدار موجودی"
                value={product.lowStockThreshold.toLocaleString('fa-IR')}
              />
            </div>
            <div>
              <DetailRow label="برند" value={product.brand || '—'} />
              <DetailRow label="واحد فروش" value={product.unit || '—'} />
              <DetailRow
                label="تاریخ ارسال برای تأیید"
                value={faDate(product.submittedAt)}
              />
              <DetailRow label="تاریخ بررسی" value={faDate(product.reviewedAt)} />
              <DetailRow label="تاریخ ثبت" value={faDate(product.createdAt)} />
            </div>
          </div>

          {product.specs && product.specs.length > 0 ? (
            <div className="mt-4">
              <h4 className="text-xs font-extrabold text-ink">مشخصات</h4>
              <div className="mt-2 grid gap-x-6 sm:grid-cols-2">
                {product.specs.map((spec, index) => (
                  <DetailRow
                    key={`${spec.name}-${index}`}
                    label={spec.name}
                    value={spec.value}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {product.status === 'REJECTED' && product.rejectionReason ? (
            <p className="mt-4 rounded-lg bg-red-50 p-3 text-xs text-red-700">
              دلیل رد: {product.rejectionReason}
            </p>
          ) : null}

          {canReview ? (
            <div className="mt-5 flex flex-col gap-3 border-t border-dashed border-[var(--vintage-border)] pt-4">
              {rejecting ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="w-full max-w-md rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-paper)] px-2 py-1.5 text-sm text-ink"
                    placeholder="دلیل رد شدن (اختیاری)"
                    value={rejectReason}
                    onChange={(event) => setRejectReason(event.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => void review(product, false)}
                    disabled={busy === `review:${product.id}`}
                    className="indeed-btn py-1.5 text-xs text-red-600 disabled:opacity-40"
                  >
                    {busy === `review:${product.id}` ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <X className="size-3.5" aria-hidden />
                    )}
                    تأیید رد
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRejecting(false);
                      setRejectReason('');
                    }}
                    className="indeed-btn py-1.5 text-xs"
                  >
                    انصراف
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void review(product, true)}
                    disabled={busy === `review:${product.id}`}
                    className="indeed-btn indeed-btn-primary py-1.5 text-xs disabled:opacity-40"
                  >
                    {busy === `review:${product.id}` ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Check className="size-3.5" aria-hidden />
                    )}
                    تأیید و انتشار
                  </button>
                  <button
                    type="button"
                    onClick={() => setRejecting(true)}
                    className="indeed-btn py-1.5 text-xs text-red-600"
                  >
                    <X className="size-3.5" aria-hidden />
                    رد کردن
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="indeed-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-ink">
              محصولات فروشگاه‌ها
            </h3>
            <p className="mt-0.5 text-xs leading-6 text-muted">
              محصولاتی که فروشگاه‌ها برای تأیید ارسال کرده‌اند. برای دیدن تمام
              اطلاعات، روی هر محصول کلیک کنید.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="indeed-btn py-1.5 text-xs"
          >
            <RefreshCw className="size-3.5" aria-hidden />
            به‌روزرسانی
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {FILTERS.map((filter) => (
            <button
              key={filter.key || 'all'}
              type="button"
              onClick={() => setStatus(filter.key)}
              className={cn(
                'rounded-full border px-3 py-1 text-[11px] font-bold transition',
                status === filter.key
                  ? 'border-brand bg-brand text-white'
                  : 'border-[var(--vintage-border)] text-muted hover:border-brand/50',
              )}
            >
              {filter.label}
            </button>
          ))}
          <label className="ms-auto flex items-center gap-1.5 rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-paper)] px-2 py-1 text-xs">
            <Search className="size-3.5 text-muted" aria-hidden />
            <input
              className="w-40 bg-transparent text-ink outline-none"
              placeholder="جستجو…"
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
          </label>
        </div>

        {loading ? (
          <p className="mt-4 flex items-center gap-2 text-xs text-muted">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            در حال بارگذاری…
          </p>
        ) : items.length === 0 ? (
          <p className="mt-4 text-xs text-muted">
            محصولی با این وضعیت یافت نشد.
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {items.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => setSelected(product)}
                  className="flex w-full items-center gap-3 rounded-lg border border-[var(--vintage-border)] p-3 text-right transition hover:border-brand/50 hover:bg-brand-light/20"
                >
                  {product.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={product.imageUrl}
                      alt=""
                      className="size-14 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <span className="flex size-14 shrink-0 items-center justify-center rounded bg-[var(--vintage-paper)] text-[10px] text-muted">
                      بدون عکس
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-ink">
                      {product.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted">
                      {product.workspace?.name ?? '—'}
                      {product.categoryRef?.name ?? product.category
                        ? ` • ${product.categoryRef?.name ?? product.category}`
                        : ''}
                      {product.sku ? ` • ${product.sku}` : ''}
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted">
                      {faPrice(product.price)} • موجودی{' '}
                      {product.stock.toLocaleString('fa-IR')} {product.unit}
                      {product.submittedAt
                        ? ` • ارسال: ${faDate(product.submittedAt)}`
                        : ''}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                      STATUS_CLASS[product.status] ??
                        'bg-neutral-100 text-neutral-600',
                    )}
                  >
                    {STATUS_LABELS[product.status] ?? product.status}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
