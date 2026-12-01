'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Building2,
  CalendarClock,
  ClipboardList,
  Headset,
  LifeBuoy,
  Receipt,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  UserRound,
  Wallet,
} from 'lucide-react';

import {
  api,
  type MyClinicVisits,
  type MySubscriptions,
  type MyWallet,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useBusinessWorkspace } from '@/lib/business-modules';
import { useCart } from '@/lib/cart';
import { useFeatures } from '@/lib/features';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/utils';

interface TicketSummary {
  open: number;
  inProgress: number;
  closed: number;
  total: number;
}

interface PaymentRow {
  status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELED';
}

function faDate(date: string | null | undefined): string {
  if (!date) return '—';
  return new Date(date).toLocaleDateString('fa-IR');
}

function faDateTime(date: string | null | undefined): string {
  if (!date) return '—';
  return new Date(date).toLocaleString('fa-IR', {
    dateStyle: 'full',
    timeStyle: 'short',
  });
}

interface QuickLink {
  href: string;
  label: string;
  description: string;
  icon: typeof Bookmark;
  feature?: string;
}

/**
 * The end-user (customer) panel. A brand-new account starts here: only the
 * customer-facing sections are advertised. The business panel is unlocked
 * later, once the user runs «شروع آسان» and a real workspace is created.
 */
const QUICK_LINKS: QuickLink[] = [
  {
    href: '/dashboard/wallet',
    label: 'کیف پول',
    description: 'موجودی، بدهی و تسویه‌حساب',
    icon: Wallet,
    feature: 'featureWallet',
  },
  {
    href: '/dashboard/cart',
    label: 'سبد خرید',
    description: 'کالاهای انتخابی از فروشگاه‌ها',
    icon: ShoppingCart,
    feature: 'featureRetailCart',
  },
  {
    href: '/dashboard/payments',
    label: 'سوابق خرید و پرداخت',
    description: 'فاکتورها و سابقه‌ی تراکنش‌ها',
    icon: Receipt,
    feature: 'featureMyPayments',
  },
  {
    href: '/dashboard/profile',
    label: 'پروفایل کاربری',
    description: 'اطلاعات حساب و امنیت',
    icon: UserRound,
  },
  {
    href: '/dashboard/tickets',
    label: 'تیکت‌های پشتیبانی',
    description: 'پیگیری درخواست‌های پشتیبانی',
    icon: LifeBuoy,
  },
  {
    href: '/dashboard/support',
    label: 'پشتیبانی آنلاین',
    description: 'گفت‌وگو با تیم پشتیبانی',
    icon: Headset,
  },
  {
    href: '/dashboard/saved',
    label: 'ذخیره‌شده‌های من',
    description: 'کسب‌وکارها و پست‌های ذخیره‌شده',
    icon: Bookmark,
  },
  {
    href: '/dashboard/notifications',
    label: 'اعلان‌ها',
    description: 'پیام‌ها و اطلاع‌رسانی‌های حساب',
    icon: Bell,
  },
  {
    href: '/dashboard/clinic',
    label: 'نوبت‌های کلینیک',
    description: 'تاریخ مراجعه و موارد مورد نیاز',
    icon: Stethoscope,
    feature: 'featureMyClinicVisits',
  },
];

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  tone = 'default',
}: {
  icon: typeof Bookmark;
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'warn' | 'ok';
}) {
  const toneClass =
    tone === 'warn'
      ? 'text-amber-600'
      : tone === 'ok'
        ? 'text-emerald-600'
        : 'text-brand';
  return (
    <div className="indeed-panel flex items-center gap-3.5 p-4">
      <span
        className={cn(
          'flex size-11 shrink-0 items-center justify-center rounded-xl border border-[var(--vintage-border)] bg-brand-light',
          toneClass,
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted">{label}</p>
        <p className="truncate text-lg font-extrabold text-ink">{value}</p>
        {hint ? <p className="text-[10px] text-muted">{hint}</p> : null}
      </div>
    </div>
  );
}

export default function UserDashboardPage() {
  const router = useRouter();
  const { token, user, hydrated } = useAuth();
  const { isFeatureVisible } = useFeatures();
  // `isFeatureVisible` is a fresh closure on every render; keep it in a ref so
  // `load` stays stable and the effect doesn't refetch in an endless loop.
  const isFeatureVisibleRef = useRef(isFeatureVisible);
  isFeatureVisibleRef.current = isFeatureVisible;
  const { workspace } = useBusinessWorkspace(hydrated && Boolean(token));
  const { count: cartCount, hydrated: cartHydrated } = useCart();
  const [wallet, setWallet] = useState<MyWallet | null>(null);
  const [tickets, setTickets] = useState<TicketSummary>({
    open: 0,
    inProgress: 0,
    closed: 0,
    total: 0,
  });
  const [paidCount, setPaidCount] = useState<number | null>(null);
  // Workspace-scoped subscription of the business selected in the header.
  const [subscription, setSubscription] = useState<MySubscriptions | null>(null);
  // The user's own clinic visits (records whose phone matches this account).
  const [clinicVisits, setClinicVisits] = useState<MyClinicVisits['items']>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const isVisible = isFeatureVisibleRef.current;
    const walletEnabled = isVisible('featureWallet');
    const paymentsEnabled = isVisible('featureMyPayments');
    const businessVisible = isVisible('featureBusinessWorkspace');
    const clinicVisible = isVisible('featureMyClinicVisits');
    const [
      walletResult,
      ticketResult,
      paymentResult,
      subscriptionResult,
      clinicResult,
    ] =
      await Promise.allSettled([
        walletEnabled ? api.get<MyWallet>('/wallet/me') : Promise.resolve(null),
        api.get<TicketSummary>('/tickets/mine/summary'),
        paymentsEnabled
          ? api.get<PaymentRow[]>('/payments/mine')
          : Promise.resolve(null),
        businessVisible
          ? api.get<MySubscriptions>('/subscriptions/me')
          : Promise.resolve(null),
        clinicVisible
          ? api.get<MyClinicVisits>('/clinic-my-visits')
          : Promise.resolve(null),
      ]);
    setWallet(
      walletResult.status === 'fulfilled' ? walletResult.value : null,
    );
    setTickets(
      ticketResult.status === 'fulfilled'
        ? ticketResult.value
        : { open: 0, inProgress: 0, closed: 0, total: 0 },
    );
    setPaidCount(
      paymentResult.status === 'fulfilled' && paymentResult.value
        ? paymentResult.value.filter((row) => row.status === 'PAID').length
        : null,
    );
    setSubscription(
      subscriptionResult.status === 'fulfilled' ? subscriptionResult.value : null,
    );
    setClinicVisits(
      clinicResult.status === 'fulfilled' && clinicResult.value
        ? clinicResult.value.items
        : [],
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!token) {
      router.replace('/login');
      return;
    }
    void load();
  }, [hydrated, token, router, load]);

  const businessVisible = isFeatureVisible('featureBusinessWorkspace');
  const onboardingVisible = isFeatureVisible('featureOnboarding');
  const clinicVisible = isFeatureVisible('featureMyClinicVisits');
  const clinicWithNext = clinicVisits.filter((item) => item.next);
  const hasBusiness = Boolean(workspace && !workspace.isPlaceholder);
  // The subscription/management of the business selected in the switcher (the
  // API scopes these to the active workspace).
  const activeSubscription =
    subscription?.workspaces?.find((item) => item.id === workspace?.id) ?? null;
  const quickLinks = QUICK_LINKS.filter(
    (item) => !item.feature || isFeatureVisible(item.feature),
  );
  const walletBalance = wallet?.balance ?? 0;
  const walletLabel =
    walletBalance < 0
      ? `${Math.abs(walletBalance).toLocaleString('fa-IR')} تومان بدهی`
      : `${walletBalance.toLocaleString('fa-IR')} تومان`;
  const cartLabel = cartHydrated
    ? `${cartCount.toLocaleString('fa-IR')} قلم`
    : '—';
  const paidLabel =
    paidCount === null ? '—' : `${paidCount.toLocaleString('fa-IR')} خرید`;
  const businessHref = onboardingVisible
    ? '/dashboard/onboarding'
    : '/dashboard/business/overview';

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">پنل من</h1>
          <p className="mt-1 text-sm text-muted">
            {user?.fullName ? `${user.fullName} عزیز، خوش آمدید` : 'خوش آمدید'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          {hasBusiness ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--vintage-border)] bg-[var(--vintage-paper)] px-2.5 py-1 text-ink">
              <Building2 className="size-3.5" aria-hidden />
              صاحب کسب‌وکار
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--vintage-border)] bg-[var(--vintage-paper)] px-2.5 py-1 text-ink">
              <UserRound className="size-3.5" aria-hidden />
              کاربر
            </span>
          )}
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[76px] w-full" />
          ))
        ) : (
          <>
            <StatTile
              icon={Wallet}
              label="کیف پول"
              value={wallet ? walletLabel : '—'}
              hint={wallet?.overdue ? 'تسویه‌حساب سررسید شده است' : undefined}
              tone={wallet?.overdue ? 'warn' : 'default'}
            />
            <StatTile
              icon={ShoppingCart}
              label="سبد خرید"
              value={cartLabel}
              hint="آماده‌ی ثبت سفارش"
            />
            <StatTile
              icon={LifeBuoy}
              label="تیکت‌های باز"
              value={tickets.open.toLocaleString('fa-IR')}
              hint={`${tickets.inProgress.toLocaleString('fa-IR')} در حال بررسی`}
              tone={tickets.open > 0 ? 'warn' : 'ok'}
            />
            <StatTile
              icon={Receipt}
              label="خریدهای موفق"
              value={paidLabel}
              hint="سابقه‌ی پرداخت‌ها"
              tone="ok"
            />
          </>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="indeed-panel p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-ink">دسترسی سریع</h2>
            <span className="text-[11px] text-muted">
              سرویس‌های حساب شما
            </span>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {quickLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className="group flex items-start gap-3 rounded-xl border border-[var(--vintage-border)] p-3 transition hover:border-brand hover:bg-brand-light/40"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
                  <item.icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-extrabold text-ink">
                    {item.label}
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-5 text-muted">
                    {item.description}
                  </span>
                </span>
                <ArrowLeft
                  className="mt-1 size-3.5 shrink-0 text-muted transition group-hover:text-brand"
                  aria-hidden
                />
              </Link>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-5">
          {businessVisible ? (
            hasBusiness && workspace ? (
              <section className="indeed-panel flex flex-col gap-3 p-5">
                <div className="flex items-center gap-2">
                  <Building2 className="size-4 text-brand" aria-hidden />
                  <h2 className="text-sm font-extrabold text-ink">
                    کسب‌وکار من
                  </h2>
                </div>
                <div className="rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-paper)] p-3">
                  <p className="text-sm font-extrabold text-ink">
                    {workspace.name}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    {workspace.industry.label} ·{' '}
                    {workspace.modules.filter((module) => module.enabled).length}{' '}
                    ماژول فعال
                  </p>
                </div>
                {activeSubscription ? (
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-paper)] p-2.5">
                      <p className="text-muted">اشتراک این کسب‌وکار</p>
                      <p className="mt-0.5 text-xs font-extrabold text-ink">
                        {activeSubscription.isFree
                          ? 'رایگان'
                          : activeSubscription.planName}
                      </p>
                      {!activeSubscription.isFree ? (
                        <p className="mt-0.5 text-[10px] text-muted">
                          {activeSubscription.planExpiresAt
                            ? `تا ${faDate(activeSubscription.planExpiresAt)}`
                            : 'دوره‌ی فعال'}
                        </p>
                      ) : null}
                    </div>
                    <div className="rounded-lg border border-[var(--vintage-border)] bg-[var(--vintage-paper)] p-2.5">
                      <p className="text-muted">بسته مدیریت</p>
                      <p className="mt-0.5 truncate text-xs font-extrabold text-ink">
                        {activeSubscription.management?.label ?? '—'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted">
                        {!activeSubscription.management
                          ? 'بدون بسته فعال'
                          : activeSubscription.management.free ||
                              !activeSubscription.management.paidUntil
                            ? 'پیش‌فرض و رایگان'
                            : `تا ${faDate(activeSubscription.management.paidUntil)}`}
                      </p>
                    </div>
                  </div>
                ) : null}
                <Link
                  href="/dashboard/business"
                  prefetch={false}
                  className="indeed-btn indeed-btn-primary py-2 text-sm"
                >
                  ورود به پنل کسب‌وکار
                  <ArrowLeft className="size-4" aria-hidden />
                </Link>
                <Link
                  href="/dashboard/business/overview"
                  prefetch={false}
                  className="text-center text-[11px] font-bold text-brand underline underline-offset-4"
                >
                  مدیریت کسب‌وکار و ماژول‌ها
                </Link>
              </section>
            ) : (
              <section className="indeed-panel border-brand/50 bg-brand-light/30 p-5">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-4 text-brand" aria-hidden />
                  <h2 className="text-sm font-extrabold text-ink">
                    کسب‌وکار خودت را بساز
                  </h2>
                </div>
                <p className="mt-2 text-xs leading-6 text-muted">
                  هنوز کسب‌وکاری نساخته‌ای. با «شروع آسان» مرحله‌به‌مرحله
                  احراز هویت، ثبت کسب‌وکار و انتخاب اشتراک را کامل کن؛ بعد از
                  آن پنل مدیریت کسب‌وکار برایت فعال می‌شود.
                </p>
                <Link
                  href={businessHref}
                  prefetch={false}
                  className="indeed-btn indeed-btn-primary mt-3 w-full py-2 text-sm"
                >
                  <Building2 className="size-4" aria-hidden />
                  ایجاد کسب‌وکار
                </Link>
              </section>
            )
          ) : null}

          {clinicVisible && clinicWithNext.length > 0 ? (
            <section className="indeed-panel p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink">
                  <Stethoscope className="size-4 text-brand" aria-hidden />
                  نوبت‌های کلینیک من
                </h2>
                <Link
                  href="/dashboard/clinic"
                  prefetch={false}
                  className="text-[11px] font-bold text-brand"
                >
                  همه
                </Link>
              </div>
              <ul className="mt-3 flex flex-col gap-2">
                {clinicWithNext.slice(0, 3).map((item, index) => (
                  <li
                    key={`${item.clinic.id}-${index}`}
                    className="rounded-lg border border-[var(--vintage-border)] bg-white p-3"
                  >
                    <p className="flex items-center justify-between gap-2 text-xs font-extrabold text-ink">
                      <span className="truncate">{item.clinic.name}</span>
                      <span className="shrink-0 text-[10px] font-bold text-brand">
                        مراجعه‌ی بعدی
                      </span>
                    </p>
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
                      <CalendarClock className="size-3.5" aria-hidden />
                      {faDateTime(item.next?.scheduledAt)}
                    </p>
                    {item.next?.requiredItems ? (
                      <p className="mt-1 flex items-start gap-1 text-[11px] text-ink">
                        <ClipboardList
                          className="mt-0.5 size-3.5 shrink-0"
                          aria-hidden
                        />
                        <span className="whitespace-pre-line">
                          {item.next.requiredItems}
                        </span>
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="indeed-panel p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-ink">
                وضعیت تیکت‌ها
              </h2>
              <Link
                href="/dashboard/tickets"
                prefetch={false}
                className="text-[11px] font-bold text-brand"
              >
                همه
              </Link>
            </div>
            <ul className="mt-3 grid grid-cols-3 gap-2 text-center">
              <li className="rounded-lg border border-[var(--vintage-border)] bg-white py-2.5">
                <p className="text-base font-extrabold text-ink">
                  {tickets.open.toLocaleString('fa-IR')}
                </p>
                <p className="text-[10px] text-muted">باز</p>
              </li>
              <li className="rounded-lg border border-[var(--vintage-border)] bg-white py-2.5">
                <p className="text-base font-extrabold text-ink">
                  {tickets.inProgress.toLocaleString('fa-IR')}
                </p>
                <p className="text-[10px] text-muted">در حال بررسی</p>
              </li>
              <li className="rounded-lg border border-[var(--vintage-border)] bg-white py-2.5">
                <p className="text-base font-extrabold text-ink">
                  {tickets.closed.toLocaleString('fa-IR')}
                </p>
                <p className="text-[10px] text-muted">بسته</p>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
