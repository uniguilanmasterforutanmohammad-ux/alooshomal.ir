/**
 * Built-in subscription plans.
 *
 * Plans are stored in the `subscription_plans` table so an admin can edit their
 * limits from the panel, but the project ships with these three defaults:
 *
 *  - free  → 1 biolink + 1 business card, social/web links hidden
 *  - eco   → 1 biolink + 1 business card, every field visible
 *  - plus  → 3 biolinks + 3 business cards, every Eco feature
 */
import { clamp } from './pagination-meta';

export const PLAN_KEYS = ['free', 'eco', 'plus'] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

/**
 * Every field a user can fill in when building a biolink / business card.
 * Admins toggle these per plan: a field hidden on the plan is masked on the
 * public page for every item its owner owns. The labels are shared by the
 * admin «اشتراک‌ها» panel so the toggles match the builder exactly.
 */
export const PLAN_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'fullName', label: 'نام و نام خانوادگی' },
  { key: 'jobTitle', label: 'عنوان شغلی' },
  { key: 'company', label: 'شرکت' },
  { key: 'bio', label: 'درباره من' },
  { key: 'phone', label: 'تلفن همراه / ثابت' },
  { key: 'otherPhones', label: 'تلفن‌های دیگر' },
  { key: 'email', label: 'ایمیل' },
  { key: 'website', label: 'وب‌سایت' },
  { key: 'address', label: 'آدرس' },
  { key: 'avatarUrl', label: 'تصویر پروفایل' },
  { key: 'logoUrl', label: 'لوگو' },
  { key: 'linkedin', label: 'لینکدین' },
  { key: 'instagram', label: 'اینستاگرام' },
  { key: 'telegram', label: 'تلگرام' },
  { key: 'twitter', label: 'ایکس (توییتر)' },
  { key: 'whatsapp', label: 'واتساپ' },
  { key: 'bale', label: 'بله' },
  { key: 'eitaa', label: 'ایتا' },
  { key: 'rubika', label: 'روبیکا' },
  { key: 'igap', label: 'آی‌گپ' },
  { key: 'soroush', label: 'سروش' },
];

export const PLAN_FIELD_KEYS: string[] = PLAN_FIELDS.map((field) => field.key);

/**
 * Fields the free plan masks: the social/web links plus the e-mail. Kept as the
 * fallback for plans that predate the per-field `hiddenFields` list, so the old
 * `showSocialLinks` flag keeps behaving the same (only now it also hides the
 * e-mail, matching the current free-plan rules).
 */
export const DEFAULT_HIDDEN_LINK_FIELDS = [
  'website',
  'email',
  'linkedin',
  'instagram',
  'telegram',
  'twitter',
  'whatsapp',
  'bale',
  'eitaa',
  'rubika',
  'igap',
  'soroush',
];

export interface PlanDefinition {
  key: PlanKey;
  name: string;
  description: string;
  price: number;
  maxBiolinks: number;
  maxBusinessCards: number;
  /** How many business workspaces the plan allows. */
  maxBusinesses: number;
  showSocialLinks: boolean;
  hiddenFields: string[];
  features: string[];
  sortOrder: number;
}

export const DEFAULT_PLANS: PlanDefinition[] = [
  {
    key: 'free',
    name: 'رایگان',
    description: 'برای شروع؛ یک کارت ویزیت و یک بیولینک با فیلدهای محدود.',
    price: 0,
    maxBiolinks: 1,
    maxBusinessCards: 1,
    maxBusinesses: 1,
    showSocialLinks: false,
    hiddenFields: DEFAULT_HIDDEN_LINK_FIELDS,
    features: [
      'یک کسب‌وکار با یک کارت ویزیت و یک بیولینک',
      'عدم نمایش لینک‌ها، شبکه‌های اجتماعی، وب‌سایت و ایمیل',
    ],
    sortOrder: 1,
  },
  {
    key: 'eco',
    name: 'اکو',
    description: 'نمایش کامل تمامی فیلدها بدون محدودیت.',
    price: 99_000,
    maxBiolinks: 1,
    maxBusinessCards: 1,
    maxBusinesses: 1,
    showSocialLinks: true,
    hiddenFields: [],
    features: [
      'یک کسب‌وکار با یک کارت ویزیت و یک بیولینک',
      'نمایش تمامی فیلدها بدون محدودیت',
    ],
    sortOrder: 2,
  },
  {
    key: 'plus',
    name: 'بلاس',
    description: 'برای حرفه‌ای‌ها؛ ظرفیت بیشتر و تمام امکانات اکو.',
    price: 199_000,
    maxBiolinks: 3,
    maxBusinessCards: 3,
    maxBusinesses: 3,
    showSocialLinks: true,
    hiddenFields: [],
    features: [
      'سه کسب‌وکار؛ هر کسب‌وکار یک کارت ویزیت و یک بیولینک',
      'دارای تمامی امکانات اشتراک اکو',
    ],
    sortOrder: 3,
  },
];

export const FREE_PLAN_KEY: PlanKey = 'free';

/**
 * Billable terms of a plan. The monthly price is the base; the longer terms
 * apply the admin's per-plan discount percentage on top of
 * `price × months`.
 */
export const PLAN_PERIOD_MONTHS = [1, 3, 6, 12] as const;
export type PlanPeriodMonths = (typeof PLAN_PERIOD_MONTHS)[number];

export function isPlanPeriodMonths(value: number): value is PlanPeriodMonths {
  return (PLAN_PERIOD_MONTHS as readonly number[]).includes(value);
}

/** The discount percentage an admin set for a given term (0 when unknown). */
export function planDiscountPercent(
  plan: {
    discount3Months?: number | null;
    discount6Months?: number | null;
    discount12Months?: number | null;
  },
  months: number,
): number {
  const raw =
    months === 3
      ? plan.discount3Months
      : months === 6
        ? plan.discount6Months
        : months === 12
          ? plan.discount12Months
          : 0;
  const value = Number(raw ?? 0);
  if (!Number.isFinite(value)) return 0;
  return clamp(Math.round(value), 0, 100);
}

/** Price of a plan for `months`, after the term discount (rounded to Toman). */
export function planPriceForMonths(
  plan: {
    price: number;
    discount3Months?: number | null;
    discount6Months?: number | null;
    discount12Months?: number | null;
  },
  months: number,
): number {
  const full = plan.price * months;
  const discount = planDiscountPercent(plan, months);
  return Math.round((full * (100 - discount)) / 100);
}

/** Adds whole months to a date (month-end safe). */
export function addMonths(from: Date, months: number): Date {
  const date = new Date(from.getTime());
  const day = date.getDate();
  date.setMonth(date.getMonth() + months);
  // e.g. 31 Jan + 1 month → 3 Mar; pull back to the last day of the target month.
  if (date.getDate() < day) date.setDate(0);
  return date;
}

/**
 * End of a subscription / management term. In every environment except
 * production a dev-only `minutes` value overrides the month maths, so a very
 * short term («۱ دقیقه» / «۲ دقیقه») can be bought to test expiry locally.
 */
export function addTerm(
  from: Date,
  months: number,
  minutes?: number | null,
): Date {
  if (minutes && Number.isFinite(minutes) && minutes > 0) {
    return new Date(from.getTime() + minutes * 60_000);
  }
  return addMonths(from, months);
}

/** True outside production — the only environment where minute terms exist. */
export function isLocalPlanEnvironment(): boolean {
  return process.env.NODE_ENV !== 'production';
}

function parseDevMinuteTerms(): number[] {
  if (!isLocalPlanEnvironment()) return [];
  const raw = process.env.PLAN_MINUTE_TERMS ?? '1,2';
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((value) => Number.parseInt(value.trim(), 10))
        .filter((value) => Number.isFinite(value) && value > 0 && value <= 1440),
    ),
  )
    .sort((a, b) => a - b)
    .slice(0, 8);
}

/**
 * Dev-only, minute-based plan terms offered alongside the normal months terms
 * (e.g. `[1, 2]` for «۱ دقیقه» / «۲ دقیقه»). Always empty in production.
 */
export const DEV_MINUTE_TERMS: number[] = parseDevMinuteTerms();

/** Whether a client-supplied minute term is one of the allowed dev values. */
export function isDevMinuteTerm(value: unknown): value is number {
  const minutes = Number(value);
  return (
    Number.isFinite(minutes) && DEV_MINUTE_TERMS.includes(minutes)
  );
}

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

/** «۲ دقیقه» — Persian label of a dev minute term. */
export function devMinuteTermLabel(minutes: number): string {
  const text = String(Math.max(0, Math.floor(minutes))).replace(
    /\d/g,
    (digit) => FA_DIGITS[Number(digit)],
  );
  return `${text} دقیقه`;
}

/** Minimal shape shared by a workspace's own plan and the owner's plan. */
export interface PlanRefLike {
  id?: string;
  name: string;
  maxBiolinks: number;
  maxBusinessCards: number;
  maxBusinesses?: number | null;
  showSocialLinks: boolean;
  hiddenFields?: string[] | null;
}

/** One scope (workspace or owner) that may carry a plan with its own expiry. */
export interface ScopedPlanRef {
  plan?: PlanRefLike | null;
  planExpiresAt?: Date | null;
}

/** True when a scoped plan exists but its term has already run out. */
export function planRefExpired(
  ref: ScopedPlanRef | null | undefined,
  now: Date = new Date(),
): boolean {
  return Boolean(ref?.planExpiresAt && ref.planExpiresAt.getTime() <= now.getTime());
}

/**
 * Effective plan for a business, in order of precedence:
 *   ۱. the workspace's own plan (falling back to free when its term expired),
 *   ۲. the owner's legacy plan (falling back to free when expired),
 *   ۳. the built-in free defaults (`null`).
 * Subscription and «مدیریت کسب‌وکار» terms are independent, so only the plan
 * (not the package) is resolved here.
 */
export function resolveEffectivePlan(
  workspace: ScopedPlanRef | null | undefined,
  owner: ScopedPlanRef | null | undefined,
  now: Date = new Date(),
): PlanRefLike | null {
  if (workspace?.plan) {
    return planRefExpired(workspace, now) ? null : workspace.plan;
  }
  if (owner?.plan) {
    return planRefExpired(owner, now) ? null : owner.plan;
  }
  return null;
}

/** Fallback limits used when a user has no plan row yet (brand new account). */
export const DEFAULT_PLAN: PlanDefinition = DEFAULT_PLANS[0];

/** The free plan only ever runs on a monthly term. */
export const FREE_PLAN_MONTHS = 1;

/** True when a plan is the built-in free plan (the fallback for everyone). */
export function isFreePlan(plan: { name: string } | null | undefined): boolean {
  return plan?.name === DEFAULT_PLAN.name;
}

export interface PlanLimits {
  name: string;
  maxBiolinks: number;
  maxBusinessCards: number;
  maxBusinesses: number;
  showSocialLinks: boolean;
  hiddenFields: string[];
}

/** Resolve the effective hidden-field list for a plan (legacy-aware). */
export function hiddenFieldsFrom(plan: {
  showSocialLinks: boolean;
  hiddenFields?: string[] | null;
} | null | undefined): string[] {
  if (!plan) return DEFAULT_HIDDEN_LINK_FIELDS;
  // The column is non-null after the backfill; a missing value falls back to
  // the legacy `showSocialLinks` semantics for safety.
  if (Array.isArray(plan.hiddenFields)) return plan.hiddenFields;
  return plan.showSocialLinks ? [] : DEFAULT_HIDDEN_LINK_FIELDS;
}

/** Null out every hidden field present on an item (public-visibility mask). */
export function applyHiddenFields<T extends Record<string, unknown>>(
  item: T,
  hidden: string[],
): T {
  if (!hidden || hidden.length === 0) return item;
  const clone: Record<string, unknown> = { ...item };
  for (const key of hidden) {
    if (key in clone) clone[key] = null;
  }
  return clone as T;
}

/**
 * Like {@link applyHiddenFields}, but the `phone` key is treated as covering
 * *both* contact numbers: a plan that hides «تلفن همراه / ثابت» nulls `phone`
 * and `mobile` together, so a masked card never leaks its mobile number.
 */
export function applyContactFieldMask<T extends Record<string, unknown>>(
  item: T,
  hidden: string[],
): T {
  const masked = applyHiddenFields(item, hidden) as Record<string, unknown>;
  if (hidden?.includes('phone')) {
    if ('mobile' in masked) masked.mobile = null;
    if ('otherPhones' in masked) masked.otherPhones = [];
  }
  return masked as T;
}

/**
 * Public-visibility mask for a record plus its owner's plan: nulls exactly the
 * field keys the plan hides. Shared by the card/biolink services and their
 * public directory read-paths so every surface hides the same fields.
 */
export function applyPlanMask<T>(
  item: T,
  plan:
    | { showSocialLinks: boolean; hiddenFields?: string[] | null }
    | null
    | undefined,
): T {
  return applyContactFieldMask(
    item as unknown as Record<string, unknown>,
    hiddenFieldsFrom(plan),
  ) as T;
}

export function planLimitsFrom(plan: {
  name: string;
  maxBiolinks: number;
  maxBusinessCards: number;
  maxBusinesses?: number | null;
  showSocialLinks: boolean;
  hiddenFields?: string[] | null;
} | null | undefined): PlanLimits {
  if (!plan) {
    return {
      name: DEFAULT_PLAN.name,
      maxBiolinks: DEFAULT_PLAN.maxBiolinks,
      maxBusinessCards: DEFAULT_PLAN.maxBusinessCards,
      maxBusinesses: DEFAULT_PLAN.maxBusinesses,
      showSocialLinks: DEFAULT_PLAN.showSocialLinks,
      hiddenFields: DEFAULT_PLAN.hiddenFields,
    };
  }
  return {
    name: plan.name,
    maxBiolinks: plan.maxBiolinks,
    maxBusinessCards: plan.maxBusinessCards,
    maxBusinesses: Math.max(1, Number(plan.maxBusinesses ?? 1)),
    showSocialLinks: plan.showSocialLinks,
    hiddenFields: hiddenFieldsFrom(plan),
  };
}
