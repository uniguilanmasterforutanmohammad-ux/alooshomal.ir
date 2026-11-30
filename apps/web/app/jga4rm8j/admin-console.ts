import type { AdminSection } from '@/components/admin/AdminShell';
import type {
  OverviewStats,
  SignupSeries,
} from '@/components/admin/AdminOverviewWidgets';
import type {
  AdminReport,
  AdminTicket,
  AdminUser,
} from '@/components/admin/AdminTables';

/** A biolink row as returned by `GET /admin/biolinks`. */
export interface AdminBiolink {
  id: string;
  slug: string;
  fullName: string;
  jobTitle: string | null;
  company: string | null;
  status: string;
  isPublished: boolean;
  /** imported, not-yet-claimed business cards (business-card rows only) */
  isUnclaimed?: boolean;
  /** this card came from an import batch and has since been claimed */
  isClaimedImport?: boolean;
  importBatchId?: string | null;
  user: { email: string; fullName: string | null };
  decidedBy?: { id: string; fullName: string | null; email: string | null } | null;
}

export type AdminBusinessCard = AdminBiolink;

/** Payload of `GET /admin/overview` used by the console dashboard. */
export interface OverviewPayload {
  stats: OverviewStats;
  recentUsers: AdminUser[];
  recentTickets: AdminTicket[];
  reports: AdminReport[];
  signupSeries: SignupSeries;
}

export const EMPTY_STATS: OverviewStats = {
  pending: 0,
  approved: 0,
  rejected: 0,
  published: 0,
  users: 0,
  scans: 0,
  openTickets: 0,
  totalTickets: 0,
  recentUsers: 0,
};

const ADMIN_SECTIONS: AdminSection[] = [
  'overview',
  'biolinks',
  'business-cards',
  'retail-products',
  'claim-requests',
  'subscriptions',
  'business-modules',
  'boosts',
  'ads',
  'points',
  'revenue',
  'finance',
  'zohal',
  'apiir',
  'inquiries',
  'wallets',
  'payments',
  'payping-oauth',
  'feeds',
  'users',
  'emails',
  'tickets',
  'support-chat',
  'news',
  'blog',
  'permissions',
  'moderators',
  'storage',
  'backups',
  'monitoring',
  'reports',
  'imports',
  'tools',
  'notifications',
  'settings',
  'settings-appearance',
  'settings-features',
  'settings-onboarding',
  'settings-templates',
  'settings-directory',
  'settings-taxonomy',
  'settings-auth',
  'settings-wallet',
  'settings-notifications',
  'settings-news',
  'social-accounts',
];

/** Validates the `?section=` query parameter before it is trusted. */
export function isAdminSection(value: string): value is AdminSection {
  return (ADMIN_SECTIONS as string[]).includes(value);
}

/** Header title/subtitle for every console panel. */
  export const PAGE_HEAD: Record<AdminSection, { title: string; sub: string }> = {
    overview: { title: 'داشبورد مدیریت', sub: 'نمای کلی پلتفرم شما در یک نگاه' },
    biolinks: { title: 'بررسی بیولینک‌ها', sub: 'تأیید، رد و ویرایش بیولینک‌ها' },
    'business-cards': {
      title: 'بررسی کارت‌های ویزیت',
      sub: 'تأیید، رد و ویرایش کارت‌های ویزیت',
    },
    'retail-products': {
      title: 'محصولات فروشگاه‌ها',
      sub: 'تأیید و رد محصولات ارسال‌شده از بسته مدیریت فروشگاه؛ با کلیک روی هر محصول تمام اطلاعات آن نمایش داده می‌شود',
    },
    'claim-requests': {
      title: 'درخواست‌های تصاحب',
      sub: 'بررسی درخواست تصاحب کارت‌های ایمپورت‌شده‌ی بدون راه ارتباطی',
    },
    subscriptions: {
      title: 'اشتراک‌ها',
      sub: 'مدیریت بسته‌ها، سقف کسب‌وکار و قیمت خدمات',
    },
    'business-modules': {
      title: 'ماژول‌های کسب‌وکار',
      sub: 'قیمت‌گذاری مدیریت‌ها و ماژول‌ها؛ با کلیک روی هر ماژول صفحه‌ی مدیریت آن باز می‌شود',
    },
    boosts: { title: 'افزایش بازدید', sub: 'بررسی و تأیید درخواست‌های پله' },
    ads: { title: 'تبلیغات', sub: 'تأیید درخواست‌های تبلیغ و تنظیمات نمایش' },
    points: { title: 'امتیازها', sub: 'مدیریت جوایز، امتیاز هر خبر و دریافت‌ها' },
    revenue: {
      title: 'گزارش درآمد',
      sub: 'برآورد درآمد هر مدل درآمدی و تعیین قیمت واحد',
    },
    finance: {
      title: 'مالیاتی',
      sub: 'بایگانی فاکتور فروش، ثبت هزینه، سود خالص و خروجی اسناد برای اداره مالیات',
    },
    zohal: {
      title: 'زحل (استعلام)',
      sub: 'سرویس‌های استعلام هویت، بانکی و خدماتی زحل؛ فعال‌سازی ماژولار و درخواست‌های تیک آبی',
    },
    apiir: {
      title: 'api.ir (استعلام)',
      sub: 'استعلام‌های api.ir از جمله اعتبار مجوز شغلی (پروانه کسب)؛ فعال‌سازی و آزمایش هر سرویس',
    },
    inquiries: {
      title: 'استعلام‌ها (زحل و api.ir)',
      sub: 'فهرست کامل و قابل جست‌وجوی همه‌ی استعلام‌های ثبت‌شده در دیتابیس',
    },
    wallets: {
      title: 'کیف پول کاربران',
      sub: 'بدهی جمع‌شده‌ی هر کاربر، سررسید تسویه و تنظیم دستی حساب',
    },
    feeds: { title: 'پست‌ها', sub: 'بررسی پست‌ها، اشتراک‌ها، بسته‌ها و تنظیمات' },
    users: { title: 'کاربران', sub: 'لیست کاربران پلتفرم' },
    emails: {
      title: 'ارسال اطلاع‌رسانی‌ها به کاربران',
      sub: 'همه‌ی ایمیل‌ها و پیامک‌های ارسال‌شده به کاربران با گیرنده، کانال و وضعیت',
    },
    tickets: { title: 'تیکت‌ها', sub: 'مدیریت تیکت‌های پشتیبانی' },
    'support-chat': {
      title: 'پشتیبانی آنلاین',
      sub: 'گفتگوی زنده با کاربران؛ پاسخ فوری در صندوق پشتیبانی',
    },
    news: {
      title: 'شهروند خبرنگار',
      sub: 'بررسی خبرهای شهروند خبرنگارها، درخواست‌ها و دسته‌بندی‌ها',
    },
    blog: {
      title: 'بلاگ',
      sub: 'نوشتن و انتشار مطالب بلاگ همراه با ویدیوی آپارات',
    },
    permissions: {
      title: 'سطوح دسترسی',
      sub: 'تعیین دسترسی هر نقش به امکانات پلتفرم',
    },
    moderators: {
      title: 'کاربران ادمین محدود',
      sub: 'ساخت حساب کاربر ادمین با تعیین سطح دسترسی برای بررسی محتوا',
    },
    storage: {
      title: 'فضای سرور',
      sub: 'حجم آپلودهای رسانه، ریشه‌ی باکت و فضای هارد دیسک سرور',
    },
    backups: {
      title: 'پشتیبان‌گیری و بازیابی',
      sub: 'بکاپ دستی از دیتابیس و رسانه‌ها، دانلود، ارسال به Google Drive یا سرور دیگر و راهنمای بازیابی',
    },
    monitoring: {
      title: 'پایش منابع سرور',
      sub: 'مصرف رم، پردازنده و دیسک و تنظیم آستانه‌ی ارسال هشدار به ایمیل و موبایل',
    },
    payments: {
      title: 'درگاه پرداخت پی‌پینگ',
      sub: 'تراکنش‌ها، تسویه، مشتریان، کد تخفیف، فاکتور، اقساطی و استعلام',
    },
    'payping-oauth': {
      title: 'درگاه پرداخت پی‌پینگ (OAuth)',
      sub: 'اتصال با ClientId/ClientSecret و آزمایش دسترسی‌های واقعی این توکن',
    },
    reports: {
      title: 'گزارش‌های سیستم',
      sub: 'تاریخچه‌ی رویدادها و اقدامات ثبت‌شده در پلتفرم',
    },
    imports: {
      title: 'ایمپورت کسب‌وکارها',
      sub: 'دسته‌های ایمپورت با تاریخ/ساعت، لینک تماس صاحبان و بازگردانی گروهی',
    },
    tools: { title: 'ابزار تست', sub: 'ایمپورت گروهی، حذف داده‌های تستی و قفل ساخت' },
    notifications: {
      title: 'اعلانات',
      sub: 'تاریخچه‌ی کامل اعلانات مدیران',
    },
    settings: {
      title: 'تنظیمات',
      sub: 'نمای کلی بخش‌های تنظیمات؛ هر بخش پنل مستقل خودش را دارد',
    },
    'settings-appearance': {
      title: 'ظاهر سایت',
      sub: 'تم سراسری سایت (vintage/modern/twitter/bazaar) و حالت تاریک',
    },
    'settings-features': {
      title: 'ویژگی‌ها و دسترسی‌ها',
      sub: 'سوئیچ فعال/نمایش هر قابلیت کاربری و نوار «توقف موقت»',
    },
    'settings-onboarding': {
      title: 'مراحل «شروع آسان»',
      sub: 'افزودن، حذف و جابه‌جایی مراحل ویزارد داشبورد کاربر',
    },
    'settings-templates': {
      title: 'قالب بیولینک',
      sub: 'فعال/غیرفعال‌کردن قالب‌های آماده‌ی صفحه‌ی بیولینک',
    },
    'settings-directory': {
      title: 'نمایش دایرکتوری',
      sub: 'چیدمان و ستون‌های نمایش دایرکتوری بیولینک و کارت ویزیت',
    },
    'settings-taxonomy': {
      title: 'شهرها و کسب‌وکارها',
      sub: 'مدیریت شهرها و دسته‌بندی‌های کسب‌وکار قابل انتخاب در فرم‌ها',
    },
    'settings-auth': {
      title: 'ورود و ثبت‌نام',
      sub: 'فعال/غیرفعال‌کردن ورود با موبایل (OTP) و ایمیل/رمز',
    },
    'settings-wallet': {
      title: 'کیف پول و تسویه',
      sub: 'مهلت تسویه‌ی بدهی کیف پول و رفتار صورتحساب‌ها',
    },
    'settings-notifications': {
      title: 'اعلان‌ها',
      sub: 'دسته‌بندی اعلان‌هایی که برای مدیر ساخته می‌شود',
    },
    'settings-news': {
      title: 'تنظیمات اخبار شهر',
      sub: 'تعداد تیترها و سطح دسترسی بخش اخبار شهروند خبرنگار',
    },
    'social-accounts': {
      title: 'شبکه‌های اجتماعی شمالی کارت',
      sub: 'نگه‌داری ایمن اکانت، نام کاربری و رمز عبور حساب‌های برند',
    },
  };
