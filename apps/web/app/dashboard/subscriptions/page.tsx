'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BadgeCheck,
  Check,
  Crown,
  CalendarDays,
  Download,
  Receipt,
  Sparkles,
  Store,
} from 'lucide-react';

import {
  api,
  WORKSPACE_STORAGE_KEY,
  type FinanceInvoice,
  type ManagementPackage,
  type MySubscriptions,
  type SubscriptionCheckout,
  type SubscriptionPayment,
  type SubscriptionPlan,
  type WorkspaceSubscription,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { printInvoiceDocument } from '@/lib/invoice-print';
import {
  PLAN_PERIODS,
  PLAN_PERIOD_LABELS,
  faMinuteLabel,
  isFreePlan,
  planDiscountPercent,
  planPriceForMonths,
  termLabel,
  type PlanPeriodMonths,
} from '@/lib/plan-periods';
import { cn } from '@/lib/utils';

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'در انتظار تأیید',
  ACTIVE: 'فعال',
  REJECTED: 'ردشده',
  CANCELLED: 'لغو شده',
};

const PAYMENT_LABELS: Record<string, string> = {
  PENDING: 'در انتظار پرداخت',
  PAID: 'پرداخت موفق',
  FAILED: 'پرداخت ناموفق',
  CANCELED: 'لغو شده',
};

type PageTab = 'current' | 'plans' | 'history';

const PAGE_TABS: Array<{ key: PageTab; label: string }> = [
  { key: 'current', label: 'اشتراک فعلی' },
  { key: 'plans', label: 'تمدید و ارتقا' },
  { key: 'history', label: 'تاریخچه پرداخت‌ها' },
];

function faPrice(amount: number): string {
  if (amount <= 0) return 'رایگان';
  return `${amount.toLocaleString('fa-IR')} تومان`;
}

function faDateTime(date: string | null | undefined): string {
  if (!date) return '—';
  return new Date(date).toLocaleString('fa-IR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export default function SubscriptionsPage() {
  const router = useRouter();
  const { token, hydrated } = useAuth();
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [mine, setMine] = useState<MySubscriptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [months, setMonths] = useState<PlanPeriodMonths>(1);
  // Dev-only minute term for the subscription (local expiry testing), plus the
  // minute options the API advertises (empty in production).
  const [planMinutes, setPlanMinutes] = useState<number | null>(null);
  const [devMinuteTerms, setDevMinuteTerms] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<PageTab>('current');
  const [invoiceBusy, setInvoiceBusy] = useState<string | null>(null);
  // Per-business management catalogue (workspace-scoped), used to show the
  // current business's package terms and renewal options.
  const [managementCatalog, setManagementCatalog] = useState<
    Record<string, ManagementPackage>
  >({});
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(
    null,
  );
  const [bizMgmtTerm, setBizMgmtTerm] = useState<Record<string, number>>({});
  const [bizBusy, setBizBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [planList, subscriptions] = await Promise.all([
        api.get<SubscriptionPlan[]>('/subscriptions/plans'),
        api.get<MySubscriptions>('/subscriptions/me'),
      ]);
      setPlans(planList);
      setMine(subscriptions);
      // The management catalogue is workspace-scoped, so it is fetched for the
      // active business (with the `x-workspace-id` header) to learn its
      // purchasable terms and renewal offer. Best-effort so a disabled module
      // never blocks the page.
      try {
        const list = subscriptions.workspaces ?? [];
        const stored =
          typeof window !== 'undefined'
            ? window.localStorage.getItem(WORKSPACE_STORAGE_KEY)
            : null;
        const target = list.find((row) => row.id === stored) ?? list[0];
        const catalog: Record<string, ManagementPackage> = {};
        if (target) {
          const packages =
            (await api.get<ManagementPackage[]>(
              '/business-modules/managements',
              { 'x-workspace-id': target.id },
            )) ?? [];
          for (const item of packages) catalog[item.key] = item;
        }
        setManagementCatalog(catalog);
      } catch {
        setManagementCatalog({});
      }
      // Dev-only short terms; absent (empty) in production.
      try {
        const options = await api.get<{
          months: number[];
          minuteTerms: number[];
        }>('/subscriptions/terms');
        setDevMinuteTerms(options?.minuteTerms ?? []);
      } catch {
        setDevMinuteTerms([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!token) {
      router.replace('/login');
      return;
    }
    void load();
  }, [hydrated, token, router, load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setActiveWorkspaceId(window.localStorage.getItem(WORKSPACE_STORAGE_KEY));
  }, []);

  // The active business's plan id (the panel is business-scoped).
  const currentPlanId = mine?.plan?.id ?? null;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const payment = params.get('payment');
    if (!payment) return;
    const planName = params.get('plan');
    const activation = params.get('activation');
    if (payment === 'success') {
      setMessage(
        activation === 'pending'
          ? `پرداخت${planName ? ` «${planName}»` : ''} با موفقیت انجام شد؛ برای فعال‌سازی، دکمه‌ی زیر را بزنید.`
          : `پرداخت با موفقیت انجام شد${planName ? ` و اشتراک «${planName}»` : ''} فعال شد.`,
      );
    } else if (payment === 'pending') {
      setMessage(
        'تأیید پرداخت در حال پردازش است؛ چند لحظه بعد این صفحه را دوباره باز کنید.',
      );
    } else {
      setError(
        'پرداخت ناموفق بود یا لغو شد. در صورت کسر وجه، با پشتیبانی تماس بگیرید.',
      );
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('payment');
    url.searchParams.delete('plan');
    url.searchParams.delete('activation');
    window.history.replaceState({}, '', url.toString());
  }, []);

  async function startPlan(plan: SubscriptionPlan) {
    setBusyPlanId(plan.id);
    setMessage(null);
    setError(null);
    try {
      // The free plan always runs on a monthly term.
      const selectedMinutes = isFreePlan(plan) ? null : planMinutes;
      const planMonths = isFreePlan(plan) || selectedMinutes ? 1 : months;
      const amount = planPriceForMonths(plan, planMonths);
      if (amount >= 1000) {
        const checkout = await api.post<SubscriptionCheckout>(
          `/subscriptions/${plan.id}/checkout`,
          {
            months: planMonths,
            ...(selectedMinutes ? { termMinutes: selectedMinutes } : {}),
          },
        );
        if (checkout?.wallet) {
          setMessage(
            'هزینه این بسته به کیف پول شما اضافه شد و اشتراک فعال شد؛ تسویه‌ی یک‌جا از بخش کیف پول انجام می‌شود.',
          );
          await load();
          return;
        }
        if (!checkout?.url) {
          throw new Error('لینک پرداخت از درگاه دریافت نشد');
        }
        window.location.href = checkout.url;
        return;
      }
      await api.post('/subscriptions/request', {
        planId: plan.id,
        months: planMonths,
      });
      setMessage(
        'درخواست شما ثبت شد. پس از تأیید مدیر، اشتراک شما فعال می‌شود.',
      );
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'شروع پرداخت ناموفق بود',
      );
    } finally {
      setBusyPlanId(null);
    }
  }

  async function activatePending(id: string) {
    setBusyPlanId(id);
    setMessage(null);
    setError(null);
    try {
      await api.post(`/subscriptions/${id}/activate`, {});
      setMessage('اشتراک جدید فعال شد.');
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'فعال‌سازی اشتراک ناموفق بود',
      );
    } finally {
      setBusyPlanId(null);
    }
  }

  /** Fetch the archived invoice of one payment and open its print/PDF view. */
  async function downloadInvoice(paymentId: string) {
    setInvoiceBusy(paymentId);
    setError(null);
    try {
      const invoice = await api.get<FinanceInvoice>(
        `/subscriptions/payments/${paymentId}/invoice`,
      );
      if (!printInvoiceDocument(invoice)) {
        setError('مرورگر پنجره‌ی چاپ را مسدود کرد؛ اجازه‌ی بازشدن پنجره را بدهید.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'دریافت فاکتور ناموفق بود');
    } finally {
      setInvoiceBusy(null);
    }
  }

  const currentSortOrder = mine?.plan?.sortOrder ?? 0;
  // The active term length of the current plan. A subscription is only
  // "current" when both the plan *and* the purchased term match, so buying
  // «اکو سه‌ماهه» while «اکو یک‌ماهه» is active still shows the normal
  // «پرداخت و فعال‌سازی» button.
  const activeRequest = [...(mine?.requests ?? [])]
    .filter(
      (request) =>
        request.status === 'ACTIVE' &&
        request.planId === currentPlanId &&
        request.startsAt,
    )
    .sort((a, b) =>
      (b.startsAt ?? '').localeCompare(a.startsAt ?? ''),
    )[0];
  const activeMonths = activeRequest?.months ?? 1;
  const pendingPlanId =
    mine?.requests.find(
      (request) =>
        request.status === 'PENDING' && request.payment?.status !== 'PAID',
    )?.planId ?? null;
  const pendingActivations =
    mine?.requests.filter(
      (request) =>
        request.status === 'PENDING' && request.payment?.status === 'PAID',
    ) ?? [];

  // Onboarding-style term encouragement: the best discount any paid plan gives
  // for each term, so the buyer can see the long-term savings at a glance.
  const paidPlans = plans.filter((plan) => !isFreePlan(plan));
  const maxDiscountForPeriod = (term: PlanPeriodMonths) =>
    paidPlans.reduce(
      (best, plan) => Math.max(best, planDiscountPercent(plan, term)),
      0,
    );
  const bestPlanDiscount = paidPlans.reduce(
    (best, plan) =>
      Math.max(
        best,
        planDiscountPercent(plan, 3),
        planDiscountPercent(plan, 6),
        planDiscountPercent(plan, 12),
      ),
    0,
  );
  // The active business and its «بسته مدیریت کسب‌وکار» terms. The panel is
  // business-scoped, so this is the business the plan section also renews.
  const currentWorkspace: WorkspaceSubscription | null =
    (mine?.workspaces ?? []).find((row) => row.id === activeWorkspaceId) ??
    (mine?.workspaces ?? [])[0] ??
    null;
  const currentMgmtKey =
    currentWorkspace?.management?.packageKey ??
    currentWorkspace?.industryKey ??
    null;
  const currentMgmtPkg = currentMgmtKey
    ? (managementCatalog[currentMgmtKey] ?? null)
    : null;
  const currentMgmtFree = Boolean(currentWorkspace?.management?.free);
  const currentMgmtPurchased = Boolean(
    currentWorkspace?.management && !currentWorkspace.management.free,
  );
  const currentMgmtTerms = currentMgmtPurchased
    ? (currentMgmtPkg?.extension?.terms ?? [])
    : (currentMgmtPkg?.terms ?? []);
  const currentMgmtTermIdx = currentWorkspace
    ? (bizMgmtTerm[currentWorkspace.id] ?? 0)
    : 0;
  const currentMgmtTerm =
    currentMgmtTerms[currentMgmtTermIdx] ?? currentMgmtTerms[0] ?? null;
  const canBuyCurrentMgmt = Boolean(
    currentWorkspace &&
      currentMgmtPkg &&
      currentMgmtPkg.totalPrice > 0 &&
      currentMgmtTerms.length > 0 &&
      !currentMgmtFree,
  );

  /** Buy/renew the «مدیریت کسب‌وکار» package of one specific business. */
  async function buyWorkspaceManagement(
    workspace: WorkspaceSubscription,
    pkg: ManagementPackage,
    term: { months: number; minutes?: number | null },
  ) {
    setBizBusy(`mgmt:${workspace.id}`);
    setError(null);
    setMessage(null);
    try {
      const result = await api.post<
        { url?: string; free?: boolean; wallet?: boolean; extended?: boolean }
      >(
        `/business-modules/managements/${pkg.key}/purchase`,
        {
          months: term.minutes ? 1 : term.months,
          ...(term.minutes ? { minutes: term.minutes } : {}),
          returnTo: '/dashboard/subscriptions',
        },
        // Target this business even when another one is globally active.
        { 'x-workspace-id': workspace.id },
      );
      if (result?.url) {
        window.location.href = result.url;
        return;
      }
      setMessage(
        result?.extended
          ? `بسته مدیریت کسب‌وکار «${workspace.name}» تمدید شد.`
          : `بسته مدیریت کسب‌وکار «${workspace.name}» فعال شد.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خرید بسته ناموفق بود');
    } finally {
      setBizBusy(null);
    }
  }

  if (loading) {
    return <p className="text-muted">در حال بارگذاری...</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-extrabold text-ink">اشتراک من</h2>
        <p className="text-sm text-muted">
          در تب «اشتراک فعلی» وضعیت اشتراک اکو/پلاس و بسته‌ی مدیریت کسب‌وکار
          همین کسب‌وکار نمایش داده می‌شود. در تب «تمدید و ارتقا» این دو اشتراک
          کاملاً جداگانه تمدید یا ارتقا می‌شوند و فاکتورها در تب «تاریخچه
          پرداخت‌ها» قرار دارند.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="بخش‌های اشتراک"
        className="indeed-panel flex flex-wrap gap-1 p-1"
      >
        {PAGE_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={cn(
              'flex-1 rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm',
              tab === item.key
                ? 'bg-brand text-white'
                : 'text-muted hover:bg-brand-light/60 hover:text-brand',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {message ? (
        <p className="rounded-lg bg-green-50 p-3 text-sm text-green-700">{message}</p>
      ) : null}
      {error ? (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
      ) : null}

      {tab === 'current' ? (
        <div className="flex flex-col gap-5">
      {!mine?.plan ? (
        <p className="indeed-panel p-4 text-sm text-muted">
          هنوز اشتراک فعالی ندارید؛ از تب «تمدید و ارتقا» یک بسته انتخاب کنید.
        </p>
      ) : null}
      {mine?.plan ? (
        <div className="indeed-panel flex items-center gap-3 p-4">
          <span className="vintage-avatar flex size-10 items-center justify-center">
            <Crown className="size-5" aria-hidden />
          </span>
          <div>
            <p className="text-xs text-muted">اشتراک فعال شما</p>
            <p className="text-lg font-extrabold text-ink">{mine.plan.name}</p>
            <p className="mt-1 text-xs text-muted">
              دوره‌ی فعلی:{' '}
              {isFreePlan(mine.plan)
                ? 'یک‌ماهه (تمدید خودکار)'
                : activeMonths > 1
                ? `${activeMonths.toLocaleString('fa-IR')} ماهه`
                : 'یک‌ماهه'}
            </p>
            {mine.planExpiresAt ? (
              <p className="mt-1 text-xs text-muted">
                اعتبار تا {faDateTime(mine.planExpiresAt)}
              </p>
            ) : null}
            {mine.planStartedAt ? (
              <p className="mt-0.5 text-[11px] text-muted">
                شروع دوره: {faDateTime(mine.planStartedAt)}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="indeed-panel p-4">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-ink">
          <Receipt className="size-4 text-brand" aria-hidden />
          بسته‌های مدیریت کسب‌وکار خریداری‌شده
        </h3>
        {mine?.businessPackages && mine.businessPackages.length > 0 ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {mine.businessPackages.map((item) => (
              <div
                key={item.workspaceId}
                className="flex items-start gap-3 rounded-xl border border-[var(--vintage-border)] bg-[var(--vintage-surface)] p-4"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
                  <Store className="size-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-extrabold text-ink">{item.name}</p>
                  <p className="mt-0.5 text-sm text-muted">{item.label}</p>
                  {item.free || !item.paidUntil ? (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      <Check className="size-3.5" aria-hidden />
                      فعال — بسته‌ی پیش‌فرض و رایگان
                    </p>
                  ) : (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      <CalendarDays className="size-3.5" aria-hidden />
                      فعال تا {faDateTime(item.paidUntil)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs leading-6 text-muted">
            هنوز «بسته مدیریت کسب‌وکار» فعالی ندارید. برای خرید آن به تب «تمدید و
            ارتقا» بروید.
          </p>
        )}
      </div>

      {pendingActivations.length > 0 ? (
        <div className="flex flex-col gap-3">
          {pendingActivations.map((request) => (
            <div
              key={request.id}
              className="indeed-panel border-amber-300 bg-amber-50/60 p-4 dark:border-amber-800/60 dark:bg-amber-950/20"
            >
              <p className="text-sm font-extrabold text-amber-900 dark:text-amber-100">
                اشتراک «{request.plan?.name ?? '—'}»
                {request.months && request.months > 1
                  ? ` (${request.months} ماهه)`
                  : ' (یک‌ماهه)'}{' '}
                پرداخت شد و آماده‌ی فعال‌سازی است.
              </p>
              <p className="mt-1 text-xs leading-6 text-amber-800 dark:text-amber-200">
                با فعال‌سازی این اشتراک، مانده‌ی روزهای اشتراک فعلی شما
                {mine?.plan?.name ? ` («${mine.plan.name}»)` : ''} از بین می‌رود.
              </p>
              <button
                type="button"
                onClick={() => void activatePending(request.id)}
                disabled={busyPlanId === request.id}
                className="indeed-btn indeed-btn-primary mt-3 py-2 text-xs disabled:opacity-60"
              >
                {busyPlanId === request.id
                  ? 'در حال فعال‌سازی...'
                  : `فعال‌سازی اشتراک ${request.plan?.name ?? ''}`}
              </button>
            </div>
          ))}
        </div>
      ) : null}
        </div>
      ) : null}

      {tab === 'plans' ? (
        <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-extrabold text-ink">اشتراک اکو / پلاس</h3>
        <span className="text-[11px] text-muted">
          — مستقل از بسته مدیریت کسب‌وکار
        </span>
      </div>
      <div className="indeed-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-sm font-bold text-ink">دوره‌ی پرداخت:</span>
          {bestPlanDiscount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Sparkles className="size-3" aria-hidden />
              تا ٪{bestPlanDiscount.toLocaleString('fa-IR')} تخفیف دوره‌های
              بلندمدت
            </span>
          ) : null}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {PLAN_PERIODS.map((period) => {
            const discount = maxDiscountForPeriod(period);
            const active = months === period;
            return (
              <button
                key={period}
                type="button"
                onClick={() => setMonths(period)}
                aria-pressed={active}
                className={cn(
                  'flex flex-col items-center rounded-lg border px-2 py-2 text-[11px] font-bold transition',
                  active
                    ? 'border-brand bg-brand text-white shadow-sm'
                    : 'border-[var(--vintage-border)] bg-[var(--vintage-surface)] text-ink hover:border-brand/50',
                )}
              >
                <span>{PLAN_PERIOD_LABELS[period]}</span>
                {discount > 0 ? (
                  <span
                    className={cn(
                      'mt-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold',
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
                    )}
                  >
                    ٪{discount.toLocaleString('fa-IR')} تخفیف
                  </span>
                ) : (
                  <span
                    className={cn(
                      'mt-0.5 text-[9px] font-normal',
                      active ? 'text-white/80' : 'text-muted',
                    )}
                  >
                    بدون تخفیف
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {devMinuteTerms.length > 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-amber-400/60 bg-amber-50/60 p-2 dark:bg-amber-950/20">
            <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
              دوره‌های آزمایشی (فقط محیط توسعه — برای تست انقضا):
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setPlanMinutes(null)}
                aria-pressed={planMinutes === null}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-[11px] font-bold transition',
                  planMinutes === null
                    ? 'border-brand bg-brand text-white'
                    : 'border-[var(--vintage-border)] bg-[var(--vintage-surface)] text-ink hover:border-brand/50',
                )}
              >
                دوره‌ی عادی
              </button>
              {devMinuteTerms.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => setPlanMinutes(minutes)}
                  aria-pressed={planMinutes === minutes}
                  className={cn(
                    'rounded-lg border px-3 py-1.5 text-[11px] font-bold transition',
                    planMinutes === minutes
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : 'border-[var(--vintage-border)] bg-[var(--vintage-surface)] text-ink hover:border-amber-400',
                  )}
                >
                  {faMinuteLabel(minutes)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <p className="mt-2 text-[11px] leading-5 text-muted">
          دوره‌های سه‌ماهه، شش‌ماهه و یک‌ساله بر پایه‌ی قیمت ماهانه و با تخفیف
          محاسبه می‌شوند؛ هرچه دوره بلندمدت‌تر، صرفه‌جویی بیشتر. پلن رایگان
          همیشه ماهانه است و در پایان هر ماه به‌صورت خودکار تمدید می‌شود.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {plans.map((plan) => {
          const free = isFreePlan(plan);
          const isCurrent = plan.id === currentPlanId;
          const isCurrentTerm = isCurrent && (free || activeMonths === months);
          const isPending = plan.id === pendingPlanId;
          // «ارتقا فقط»: a lower plan cannot be bought from a higher one.
          const isDowngrade = !isCurrent && plan.sortOrder < currentSortOrder;
          const amount = planPriceForMonths(plan, free ? 1 : months);
          const discount = free ? 0 : planDiscountPercent(plan, months);
          const fullPrice = plan.price * (free ? 1 : months);
          const savings = Math.max(fullPrice - amount, 0);
          const bestDiscount = Math.max(
            planDiscountPercent(plan, 3),
            planDiscountPercent(plan, 6),
            planDiscountPercent(plan, 12),
          );
          const busy = busyPlanId === plan.id;
          return (
            <div
              key={plan.id}
              className={cn(
                'indeed-panel flex flex-col p-4 sm:p-5',
                isCurrentTerm && 'border-brand ring-2 ring-brand/30',
                isDowngrade && 'opacity-60',
              )}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-ink">{plan.name}</h3>
                {isCurrent ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-brand-light px-2 py-0.5 text-[10px] font-bold text-brand">
                    <BadgeCheck className="size-3" aria-hidden />
                    فعلی
                  </span>
                ) : null}
              </div>

              {plan.description ? (
                <p className="mt-2 text-sm text-muted">{plan.description}</p>
              ) : null}

              <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-2xl font-extrabold text-brand">
                <span>{faPrice(amount)}</span>
                <span className="text-[11px] font-normal text-muted">
                  / {PLAN_PERIOD_LABELS[free ? 1 : months]}
                </span>
                {!free && discount > 0 ? (
                  <span className="text-sm font-normal text-muted line-through">
                    {faPrice(fullPrice)}
                  </span>
                ) : null}
              </p>
              {!free && discount > 0 ? (
                <p className="mt-1 inline-flex w-fit items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <Sparkles className="size-3" aria-hidden />
                  ٪{discount.toLocaleString('fa-IR')} تخفیف —{' '}
                  {faPrice(savings)} صرفه‌جویی
                </p>
              ) : !free && bestDiscount > 0 ? (
                <p className="mt-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  با دوره‌های بلندمدت تا ٪
                  {bestDiscount.toLocaleString('fa-IR')} تخفیف
                </p>
              ) : null}
              {free ? (
                <p className="mt-1 text-xs text-muted">
                  دوره‌ی ماهانه؛ تمدید خودکار
                </p>
              ) : null}

              <ul className="mt-4 flex flex-1 flex-col gap-2 text-sm">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-ink">
                    <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={isCurrentTerm || isPending || isDowngrade || busy}
                onClick={() => startPlan(plan)}
                className={cn(
                  'indeed-btn mt-4 w-full py-2 text-xs sm:mt-5 sm:text-sm',
                  isCurrentTerm
                    ? 'indeed-btn-secondary'
                    : 'indeed-btn-primary',
                  (isCurrentTerm || isPending || isDowngrade) &&
                    'opacity-70',
                )}
              >
                {isCurrentTerm
                  ? 'اشتراک فعلی شما'
                  : isDowngrade
                    ? 'امکان تنزل اشتراک وجود ندارد'
                    : isPending
                      ? 'در انتظار تأیید مدیر'
                      : busy
                        ? amount >= 1000
                          ? 'در حال انتقال به درگاه...'
                          : 'در حال ثبت...'
                        : amount >= 1000
                          ? 'پرداخت و فعال‌سازی'
                          : 'درخواست اشتراک'}
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <h3 className="text-sm font-extrabold text-ink">
          بسته مدیریت کسب‌وکار
        </h3>
        <span className="text-[11px] text-muted">
          — مستقل از اشتراک اکو / پلاس
        </span>
      </div>
      <div className="indeed-panel p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
              <Store className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-extrabold text-ink">
                {currentWorkspace
                  ? currentWorkspace.management?.label ??
                    currentMgmtPkg?.label ??
                    'بسته مدیریت کسب‌وکار'
                  : 'بسته مدیریت کسب‌وکار'}
              </p>
              <p className="mt-1 text-[11px] leading-6 text-muted">
                {currentWorkspace
                  ? `برای کسب‌وکار «${currentWorkspace.name}»؛ این بسته جدا از اشتراک اکو/پلاس تمدید یا ارتقا می‌شود.`
                  : 'ابتدا یک کسب‌وکار بسازید تا بسته مدیریت آن نمایش داده شود.'}
              </p>
            </div>
          </div>
          {currentWorkspace?.management ? (
            currentMgmtFree || !currentWorkspace.management.paidUntil ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                فعال — پیش‌فرض و رایگان
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                فعال تا {faDateTime(currentWorkspace.management.paidUntil)}
              </span>
            )
          ) : currentWorkspace ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              هنوز خریداری نشده
            </span>
          ) : null}
        </div>

        {currentWorkspace && currentMgmtPkg ? (
          <div className="mt-3">
            {currentMgmtPkg.description ? (
              <p className="text-[11px] leading-6 text-muted">
                {currentMgmtPkg.description}
              </p>
            ) : null}
            {canBuyCurrentMgmt && currentMgmtTerm ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {currentMgmtTerms.map((term, index) => {
                    const active = currentMgmtTermIdx === index;
                    return (
                      <button
                        key={index}
                        type="button"
                        onClick={() =>
                          setBizMgmtTerm((prev) => ({
                            ...prev,
                            [currentWorkspace.id]: index,
                          }))
                        }
                        aria-pressed={active}
                        className={cn(
                          'rounded-full border px-3 py-1 text-[11px] font-bold transition',
                          active
                            ? 'border-brand bg-brand text-white'
                            : 'border-[var(--vintage-border)] text-muted hover:border-brand/50',
                        )}
                      >
                        {termLabel(term)}
                        {term.discount > 0 ? (
                          <span className="ms-1 font-normal">
                            ٪{term.discount.toLocaleString('fa-IR')} تخفیف
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={bizBusy === `mgmt:${currentWorkspace.id}`}
                  onClick={() =>
                    void buyWorkspaceManagement(
                      currentWorkspace,
                      currentMgmtPkg,
                      currentMgmtTerm,
                    )
                  }
                  className="indeed-btn indeed-btn-primary ms-auto py-2 text-xs disabled:opacity-60"
                >
                  {bizBusy === `mgmt:${currentWorkspace.id}`
                    ? 'در حال انتقال به درگاه...'
                    : `${
                        currentMgmtPurchased
                          ? 'تمدید بسته مدیریت'
                          : 'خرید بسته مدیریت'
                      } — ${faPrice(currentMgmtTerm.price)}`}
                </button>
              </div>
            ) : currentMgmtFree ? (
              <p className="mt-3 text-[11px] leading-6 text-muted">
                این کسب‌وکار روی بسته‌ی پایه‌ی رایگان است؛ برای دریافت بسته‌ی
                مدیریتی اختصاصی با پشتیبانی تماس بگیرید.
              </p>
            ) : (
              <p className="mt-3 text-[11px] leading-6 text-muted">
                برای این بسته دوره‌ی قابل تمدیدی تعریف نشده است.
              </p>
            )}
          </div>
        ) : null}
      </div>
        </div>
      ) : null}

      {tab === 'history' ? (
        <div className="flex flex-col gap-5">
      {mine && mine.requests.length > 0 ? (
        <div className="indeed-panel overflow-hidden">
          <div className="border-b border-dashed border-[var(--vintage-border)] px-5 py-3">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-ink">
              <Sparkles className="size-4 text-brand" aria-hidden />
              تاریخچه درخواست‌ها
            </h3>
          </div>
          <ul className="divide-y divide-[var(--vintage-border)]">
            {mine.requests.map((request) => (
              <li
                key={request.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"
              >
                <span className="font-bold text-ink">{request.plan?.name ?? '—'}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px] font-bold',
                    request.status === 'ACTIVE'
                      ? 'bg-green-50 text-green-700'
                      : request.status === 'REJECTED'
                        ? 'bg-red-50 text-red-700'
                        : 'bg-amber-50 text-amber-700',
                  )}
                >
                  {STATUS_LABELS[request.status] ?? request.status}
                </span>
                <span className="flex w-full flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  <span>تاریخ درخواست: {faDateTime(request.requestedAt)}</span>
                  {request.decidedAt ? (
                    <span>
                      {request.status === 'REJECTED' ? 'تاریخ رد' : 'تاریخ تأیید'}:{' '}
                      {faDateTime(request.decidedAt)}
                    </span>
                  ) : null}
                </span>
                {request.adminNote ? (
                  <span className="w-full text-xs text-muted">
                    یادداشت مدیر: {request.adminNote}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {mine?.payments && mine.payments.length > 0 ? (
        <div className="indeed-panel overflow-hidden">
          <div className="border-b border-dashed border-[var(--vintage-border)] px-5 py-3">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-ink">
              <Sparkles className="size-4 text-brand" aria-hidden />
              تاریخچه پرداخت‌ها
            </h3>
          </div>
          <ul className="divide-y divide-[var(--vintage-border)]">
            {mine.payments.map((payment: SubscriptionPayment) => {
              const addonOnly = (payment.months ?? 1) === 0;
              const addonNames = (payment.businessPackages ?? [])
                .map((item) => item.businessName || item.label)
                .filter(Boolean);
              return (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 text-sm"
                >
                  <span className="text-base font-extrabold text-ink">
                    {addonOnly
                      ? 'بسته مدیریت کسب‌وکار'
                      : payment.plan?.name ?? '—'}
                  </span>
                  <span className="text-sm font-bold text-brand">
                    {faPrice(payment.amount)}
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[11px] font-bold',
                      payment.status === 'PAID'
                        ? 'bg-green-50 text-green-700'
                        : payment.status === 'FAILED'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-amber-50 text-amber-700',
                    )}
                  >
                    {PAYMENT_LABELS[payment.status] ?? payment.status}
                  </span>
                  <span className="w-full text-xs text-muted">
                    تاریخ: {faDateTime(payment.createdAt)}
                    {addonOnly
                      ? ' · افزودنی میان‌دوره‌ای'
                      : payment.months && payment.months > 1
                        ? ` · دوره‌ی ${payment.months} ماهه`
                        : ''}
                    {payment.refId ? ` · کد رهگیری: ${payment.refId}` : ''}
                  </span>
                  {payment.withBusinessPackage ? (
                    <span className="flex w-full flex-wrap items-center gap-1.5 text-xs text-muted">
                      شامل «بسته مدیریت کسب‌وکار»
                      {addonNames.length > 0
                        ? addonNames.map((name) => (
                            <span
                              key={name}
                              className="inline-flex items-center gap-1 rounded-full bg-brand-light px-2 py-0.5 font-bold text-brand"
                            >
                              <Store className="size-3" aria-hidden />
                              {name}
                            </span>
                          ))
                        : null}
                    </span>
                  ) : null}
                  {payment.failureReason ? (
                    <span className="w-full text-xs text-red-600">
                      {payment.failureReason}
                    </span>
                  ) : null}
                  {payment.status === 'PAID' ? (
                    <button
                      type="button"
                      onClick={() => void downloadInvoice(payment.id)}
                      disabled={invoiceBusy === payment.id}
                      className="indeed-btn indeed-btn-secondary flex items-center gap-1.5 py-1.5 text-[11px] disabled:opacity-60"
                    >
                      <Download className="size-3.5" aria-hidden />
                      {invoiceBusy === payment.id
                        ? 'در حال دریافت...'
                        : 'دانلود فاکتور'}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {(!mine ||
        (mine.requests.length === 0 && (mine.payments?.length ?? 0) === 0)) ? (
        <p className="indeed-panel p-4 text-sm text-muted">
          هنوز پرداخت یا درخواستی ثبت نشده است.
        </p>
      ) : null}
        </div>
      ) : null}
    </div>
  );
}
