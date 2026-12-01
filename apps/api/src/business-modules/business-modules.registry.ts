/**
 * Single source of truth for the modular business panel.
 *
 * A *module* is one independently switchable capability (accommodations,
 * reservations, CRM, business cards, biolinks, …). An *industry package* is a
 * curated bundle of modules for one trade (daily rental, retail, …). The web
 * panel is rendered from this registry, so adding a capability is a code-only
 * change:
 *
 *   1. add a definition below,
 *   2. add it to one or more industry packages,
 *   3. gate its API controller with `@RequireModule('<key>')`,
 *   4. add its dashboard route (the nav metadata below drives the UI).
 *
 * Per-workspace enablement is persisted in `business_module_activations`.
 * Existing features (business cards, biolinks) are registered here too, but
 * keep `enforced: false` for backward compatibility — their global admin
 * feature flags remain the enforcement point.
 */

export interface BusinessModuleNav {
  href: string;
  label: string;
  /** lucide-react icon name used by the web panel. */
  icon: string;
  exact?: boolean;
}

export interface BusinessModuleDefinition {
  key: string;
  label: string;
  description: string;
  group: string;
  icon: string;
  /** enabled when the workspace has no explicit activation row. */
  defaultEnabled: boolean;
  /**
   * Whether the module must be bought (admin-priced) before it can be turned
   * on. The two identity modules (business card + biolink) are free defaults;
   * everything else is a paid «مدیریت کسب‌وکار» the user purchases.
   */
  billable: boolean;
  /** whether the API enforces the per-workspace activation. */
  enforced: boolean;
  /** module keys that must be enabled first. */
  dependsOn?: string[];
  /** global admin feature flag that can stop the module for everyone. */
  featureFlag?: string;
  nav?: BusinessModuleNav;
  /** public route prefixes owned by this module (for the visibility switch). */
  publicRoutes?: string[];
  /** short bullet list shown on the module card. */
  capabilities: string[];
}

export interface IndustryPackageDefinition {
  key: string;
  label: string;
  description: string;
  /**
   * Whether this management is offered for purchase in the user panel.
   * Placeholder packages stay hidden until their modules are ready.
   */
  available?: boolean;
  /** every module this package can offer. */
  modules: string[];
  /** modules enabled when a workspace adopts the package. */
  defaultModules: string[];
}

export const BUSINESS_MODULES: BusinessModuleDefinition[] = [
  {
    key: 'businessCards',
    label: 'کارت ویزیت دیجیتال',
    description:
      'کارت ویزیت عمومی کسب‌وکار با اطلاعات تماس، گالری و لینک‌های اجتماعی.',
    group: 'هویت و حضور آنلاین',
    icon: 'BadgeCheck',
    defaultEnabled: true,
    billable: false,
    enforced: true,
    featureFlag: 'allowBusinessCardCreation',
    nav: {
      href: '/dashboard/business/cards',
      label: 'کارت‌های ویزیت',
      icon: 'BadgeCheck',
    },
    publicRoutes: ['/business-cards', '/categories', '/business'],
    capabilities: ['پروفایل عمومی کسب‌وکار', 'گالری تصاویر', 'لینک‌های تماس'],
  },
  {
    key: 'biolinks',
    label: 'بیولینک',
    description:
      'صفحه‌ی لینک‌های شخصی/کسب‌وکار برای اینستاگرام و شبکه‌های اجتماعی.',
    group: 'هویت و حضور آنلاین',
    icon: 'IdCard',
    defaultEnabled: true,
    billable: false,
    enforced: true,
    featureFlag: 'allowBiolinkCreation',
    nav: { href: '/dashboard/business/biolinks', label: 'بیولینک‌ها', icon: 'IdCard' },
    publicRoutes: ['/biolinks'],
    capabilities: ['صفحه‌ی لینک عمومی', 'قالب‌های ظاهری', 'اتصال به کارت ویزیت'],
  },
  {
    key: 'feeds',
    label: 'پست و محتوای اجتماعی',
    description: 'انتشار پست، تصویر و محتوای کوتاه در فید کاربران.',
    group: 'محتوا و بازاریابی',
    icon: 'ImagePlus',
    defaultEnabled: false,
    billable: true,
    enforced: false,
    featureFlag: 'featureFeedPosts',
    nav: { href: '/dashboard/feeds', label: 'پست‌های من', icon: 'ImagePlus' },
    publicRoutes: ['/feeds'],
    capabilities: ['انتشار پست', 'موضوع و هشتگ', 'تعامل کاربران'],
  },
  {
    key: 'accommodationRental',
    label: 'اقامتگاه‌ها و واحدهای اجاره',
    description:
      'ثبت اقامتگاه، واحدها، عکس‌ها، امکانات و صفحه‌ی عمومی رزرو.',
    group: 'اقامت و سفر',
    icon: 'House',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featureAccommodationRental',
    nav: {
      href: '/dashboard/business/accommodations',
      label: 'اقامتگاه‌ها',
      icon: 'House',
    },
    publicRoutes: ['/stay'],
    capabilities: [
      'ثبت چند اقامتگاه',
      'عکس و امکانات',
      'صفحه‌ی عمومی و فرم درخواست رزرو',
    ],
  },
  {
    key: 'accommodationReservations',
    label: 'رزروها و تقویم',
    description:
      'مدیریت درخواست‌های رزرو، تأیید/رد، تقویم مسدودی و وضعیت اقامت.',
    group: 'اقامت و سفر',
    icon: 'CalendarCheck',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['accommodationRental'],
    nav: {
      href: '/dashboard/business/bookings',
      label: 'رزروها و تقویم',
      icon: 'CalendarCheck',
    },
    capabilities: ['صف درخواست رزرو', 'تغییر وضعیت', 'مسدودکردن تاریخ‌ها'],
  },
  {
    key: 'accommodationChannels',
    label: 'کانال‌های رزرو',
    description:
      'مدیریت سایت‌ها و پلتفرم‌های واسط (بوکینگ، جاباما، اینستاگرام و …).',
    group: 'اقامت و سفر',
    icon: 'Globe',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['accommodationRental'],
    nav: {
      href: '/dashboard/business/channels',
      label: 'کانال‌های رزرو',
      icon: 'Globe',
    },
    capabilities: ['فهرست پلتفرم‌ها', 'حساب و لینک هر کانال', 'نمایش در صفحه‌ی عمومی'],
  },
  {
    key: 'crm',
    label: 'مدیریت مشتریان (CRM)',
    description:
      'دفترچه‌ی مشتریان مشترک: تماس، برچسب، یادداشت و تاریخچه‌ی تعامل.',
    group: 'مشتریان',
    icon: 'Users',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featureCrm',
    nav: {
      href: '/dashboard/business/customers',
      label: 'مشتریان',
      icon: 'Users',
    },
    capabilities: ['پروفایل مشتری', 'برچسب و یادداشت', 'تاریخچه‌ی رزرو و تماس'],
  },
  {
    key: 'retailCatalog',
    label: 'کاتالوگ محصولات',
    description:
      'ثبت محصول، قیمت، موجودی، عکس، محدوده‌ی فروش شهری و صفحه‌ی عمومی فروشگاه.',
    group: 'فروشگاه و خرده‌فروشی',
    icon: 'ShoppingBag',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featureRetailCatalog',
    nav: {
      href: '/dashboard/business/products',
      label: 'محصولات',
      icon: 'ShoppingBag',
    },
    publicRoutes: ['/shop'],
    capabilities: [
      'ثبت محصول و دسته‌بندی',
      'قیمت و موجودی',
      'محدوده‌ی فروش و دریافت حضوری',
      'صفحه‌ی عمومی فروشگاه',
    ],
  },
  {
    key: 'retailOrders',
    label: 'سفارش‌ها و فروش',
    description:
      'صف سفارش‌ها، روش تحویل (اسنپ/حضوری)، پیگیری با لینک اختصاصی، لغو و بازپرداخت.',
    group: 'فروشگاه و خرده‌فروشی',
    icon: 'PackageCheck',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['retailCatalog'],
    featureFlag: 'featureRetailOrders',
    nav: {
      href: '/dashboard/business/orders',
      label: 'سفارش‌ها',
      icon: 'PackageCheck',
    },
    capabilities: [
      'صف سفارش و وضعیت پرداخت',
      'ارسال با پیک یا دریافت حضوری',
      'پیگیری با لینک اختصاصی',
      'لغو و بازپرداخت',
    ],
  },
  {
    key: 'retailInventory',
    label: 'انبار و موجودی',
    description:
      'کاردکس ورود/خروج کالا، هشدار موجودی کم، ضایعات/مرجوعی و اصلاح دستی انبار.',
    group: 'فروشگاه و خرده‌فروشی',
    icon: 'Boxes',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['retailCatalog'],
    featureFlag: 'featureRetailInventory',
    nav: {
      href: '/dashboard/business/inventory',
      label: 'انبار',
      icon: 'Boxes',
    },
    capabilities: [
      'کاردکس ورود/خروج',
      'هشدار موجودی کم',
      'ضایعات و مرجوعی',
      'اصلاح دستی موجودی',
    ],
  },
  {
    key: 'retailReports',
    label: 'گزارش فروش و سود',
    description:
      'داشبورد فروش خالص، سود هر سفارش، واریزی‌های تطبیق‌نیافته و گزارش روزانه.',
    group: 'فروشگاه و خرده‌فروشی',
    icon: 'BarChart3',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['retailOrders'],
    featureFlag: 'featureRetailReports',
    nav: {
      href: '/dashboard/business/reports',
      label: 'گزارش فروش',
      icon: 'BarChart3',
    },
    capabilities: [
      'فروش خالص و سود سفارش',
      'واریزی‌های تطبیق‌نیافته',
      'گزارش روزانه و روش تحویل',
      'کالاهای کم‌موجود',
    ],
  },
  {
    key: 'buildingUnits',
    label: 'ساختمان، واحدها و ساکنان',
    description:
      'ثبت ساختمان‌ها، واحدها، مالک/مستأجر و تاریخ سکونت با حساب مستقل هر ساختمان.',
    group: 'مدیریت ساختمان',
    icon: 'Building2',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featureBuildingUnits',
    nav: {
      href: '/dashboard/business/buildings',
      label: 'ساختمان‌ها',
      icon: 'Building2',
    },
    capabilities: ['چند ساختمان مستقل', 'واحد و متراژ', 'مالک و مستأجر'],
  },
  {
    key: 'buildingCharges',
    label: 'شارژ و صورتحساب',
    description:
      'صدور شارژ ماهانه یا هزینه‌ی موردی، مطالبات هر واحد و تطبیق پرداخت/رسید.',
    group: 'مدیریت ساختمان',
    icon: 'ReceiptText',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['buildingUnits'],
    featureFlag: 'featureBuildingCharges',
    nav: {
      href: '/dashboard/business/charges',
      label: 'شارژها',
      icon: 'ReceiptText',
    },
    capabilities: [
      'صدور شارژ تکی و گروهی',
      'سهم ثابت یا بر اساس متراژ',
      'ثبت و تأیید پرداخت',
    ],
  },
  {
    key: 'buildingFinance',
    label: 'حسابداری ساختمان',
    description:
      'وصولی‌ها، هزینه‌ها، مانده صندوق و گردش مالی هر ساختمان به‌صورت جداگانه.',
    group: 'مدیریت ساختمان',
    icon: 'Wallet',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['buildingCharges'],
    featureFlag: 'featureBuildingFinance',
    nav: {
      href: '/dashboard/business/building-finance',
      label: 'حسابداری',
      icon: 'Wallet',
    },
    capabilities: ['ثبت هزینه', 'مانده صندوق', 'هزینه به تفکیک دسته'],
  },
  {
    key: 'buildingMaintenance',
    label: 'خرابی و نگهداری',
    description:
      'ثبت خرابی با اولویت و مسئول، پیگیری تا رفع مشکل و ثبت هزینه‌ی نهایی.',
    group: 'مدیریت ساختمان',
    icon: 'Wrench',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['buildingUnits'],
    featureFlag: 'featureBuildingMaintenance',
    nav: {
      href: '/dashboard/business/maintenance',
      label: 'نگهداری',
      icon: 'Wrench',
    },
    capabilities: ['ثبت خرابی', 'اولویت و مسئول', 'هزینه‌ی تعمیر'],
  },
  {
    key: 'propertyFiles',
    label: 'بانک فایل‌های ملکی',
    description:
      'ثبت فروش/رهن/اجاره، مشخصات ملک، امکانات، عکس و وضعیت فایل با تفکیک اطلاعات خصوصی مالک.',
    group: 'مشاورین املاک',
    icon: 'House',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featurePropertyFiles',
    nav: {
      href: '/dashboard/business/property-files',
      label: 'فایل‌های ملکی',
      icon: 'House',
    },
    capabilities: ['فروش/رهن/اجاره', 'وضعیت و استعلام', 'کنترل فایل تکراری'],
  },
  {
    key: 'propertyCrm',
    label: 'مشتریان و تقاضاها',
    description:
      'ثبت خریدار/مستأجر، بودجه و محله‌های مدنظر، مشاور مسئول و اقدام بعدی همراه تطبیق با فایل‌ها.',
    group: 'مشاورین املاک',
    icon: 'Users',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['propertyFiles'],
    featureFlag: 'featurePropertyCrm',
    nav: {
      href: '/dashboard/business/property-leads',
      label: 'تقاضاها',
      icon: 'Users',
    },
    capabilities: ['پرونده‌ی تقاضا', 'اقدام بعدی', 'تطبیق فایل با تقاضا'],
  },
  {
    key: 'propertyVisits',
    label: 'بازدید و مذاکره',
    description:
      'هماهنگی زمان بازدید، ثبت نتیجه و پیشنهاد قیمت با اتصال به فایل و تقاضای مشتری.',
    group: 'مشاورین املاک',
    icon: 'CalendarCheck',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['propertyFiles', 'propertyCrm'],
    featureFlag: 'featurePropertyVisits',
    nav: {
      href: '/dashboard/business/property-visits',
      label: 'بازدیدها',
      icon: 'CalendarCheck',
    },
    capabilities: ['زمان‌بندی بازدید', 'نتیجه و پیشنهاد قیمت', 'یادآوری قرار'],
  },
  {
    key: 'propertyFinance',
    label: 'قرارداد و کمیسیون',
    description:
      'ثبت قرارداد، حق‌الزحمه‌ی مورد انتظار و وصول‌شده، سهم دفتر/مشاور/معرف و وضعیت تسویه.',
    group: 'مشاورین املاک',
    icon: 'FileSignature',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['propertyFiles'],
    featureFlag: 'featurePropertyFinance',
    nav: {
      href: '/dashboard/business/property-contracts',
      label: 'قراردادها',
      icon: 'FileSignature',
    },
    capabilities: ['قرارداد و بایگانی', 'سهم همکاران', 'وضعیت تسویه'],
  },
  {
    key: 'propertyReports',
    label: 'داشبورد عملکرد املاک',
    description:
      'فایل فعال و کهنه، تقاضای بی‌پیگیری، بازدید، نسبت تبدیل و وصولی به تفکیک مشاور و محله.',
    group: 'مشاورین املاک',
    icon: 'BarChart3',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['propertyFiles'],
    featureFlag: 'featurePropertyReports',
    nav: {
      href: '/dashboard/business/property-reports',
      label: 'گزارش املاک',
      icon: 'BarChart3',
    },
    capabilities: ['نسبت تبدیل', 'وصولی به تفکیک مشاور', 'فایل کهنه'],
  },
  {
    key: 'eduClasses',
    label: 'کلاس‌ها و خدمات آموزشی',
    description:
      'تعریف کلاس خصوصی/نیمه‌خصوصی/گروهی، حضوری/آنلاین، سطح، ظرفیت، مدت جلسه و بسته‌ی جلسات.',
    group: 'مربیان و آموزشگاه',
    icon: 'GraduationCap',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featureEduClasses',
    nav: {
      href: '/dashboard/business/edu-classes',
      label: 'کلاس‌ها',
      icon: 'GraduationCap',
    },
    capabilities: ['کلاس و خدمت', 'ظرفیت و سطح', 'بسته‌ی جلسات'],
  },
  {
    key: 'eduStudents',
    label: 'هنرجویان و ثبت‌نام',
    description:
      'پرونده‌ی هنرجو/ولی، ثبت‌نام در کلاس، بسته‌ی جلسات و یادداشت برنامه و پیشرفت.',
    group: 'مربیان و آموزشگاه',
    icon: 'Users',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['eduClasses'],
    featureFlag: 'featureEduStudents',
    nav: {
      href: '/dashboard/business/edu-students',
      label: 'هنرجویان',
      icon: 'Users',
    },
    capabilities: ['پرونده‌ی هنرجو', 'ثبت‌نام و ظرفیت', 'برنامه و پیشرفت'],
  },
  {
    key: 'eduAttendance',
    label: 'تقویم، حضور و جبرانی',
    description:
      'زمان‌بندی جلسات، ثبت حضور/غیبت، مصرف اعتبار بسته و جلسه‌ی جبرانی.',
    group: 'مربیان و آموزشگاه',
    icon: 'CalendarCheck',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['eduStudents'],
    featureFlag: 'featureEduAttendance',
    nav: {
      href: '/dashboard/business/edu-attendance',
      label: 'حضور و غیاب',
      icon: 'CalendarCheck',
    },
    capabilities: ['تقویم جلسات', 'حضور و غیاب', 'اعتبار و جبرانی'],
  },
  {
    key: 'eduTuition',
    label: 'شهریه و اقساط',
    description:
      'صورتحساب شهریه، تخفیف، اقساط، مانده بدهی و تطبیق رسید/کارت‌به‌کارت.',
    group: 'مربیان و آموزشگاه',
    icon: 'Wallet',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['eduStudents'],
    featureFlag: 'featureEduTuition',
    nav: {
      href: '/dashboard/business/edu-tuition',
      label: 'شهریه',
      icon: 'Wallet',
    },
    capabilities: ['مانده شهریه', 'تأیید رسید', 'تخفیف و اقساط'],
  },
  {
    key: 'eduFinance',
    label: 'هزینه و تسویه مربی',
    description:
      'ثبت هزینه‌ی کلاس (سالن، مواد، دستمزد) و تسویه‌ی مربیان بر مبنای جلسه/درصد/ثابت.',
    group: 'مربیان و آموزشگاه',
    icon: 'ReceiptText',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['eduClasses'],
    featureFlag: 'featureEduFinance',
    nav: {
      href: '/dashboard/business/edu-finance',
      label: 'هزینه و تسویه',
      icon: 'ReceiptText',
    },
    capabilities: ['هزینه‌ی کلاس', 'سود کلاس', 'تسویه‌ی مربی'],
  },
  {
    key: 'eduReports',
    label: 'داشبورد آموزش',
    description:
      'ظرفیت پرشده، نرخ حضور، مطالبات شهریه، وصولی و سود هر کلاس.',
    group: 'مربیان و آموزشگاه',
    icon: 'BarChart3',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['eduStudents'],
    featureFlag: 'featureEduReports',
    nav: {
      href: '/dashboard/business/edu-reports',
      label: 'گزارش آموزش',
      icon: 'BarChart3',
    },
    capabilities: ['نرخ حضور', 'مطالبات و وصولی', 'سود کلاس'],
  },
  {
    key: 'clinicPatients',
    label: 'پرونده‌ی بیماران',
    description:
      'دفترچه‌ی بیماران مطب/کلینیک با شماره پرونده، تماس، کد ملی و یادداشت داخلی.',
    group: 'درمان و کلینیک',
    icon: 'Stethoscope',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featureClinicPatients',
    nav: {
      href: '/dashboard/business/clinic-patients',
      label: 'بیماران',
      icon: 'Stethoscope',
    },
    capabilities: ['پرونده‌ی بیمار', 'جستجوی سریع', 'لینک صفحه‌ی بیمار'],
  },
  {
    key: 'clinicAppointments',
    label: 'نوبت و تاریخ مراجعه',
    description:
      'ثبت تاریخ مراجعه‌ی بعدی، موارد مورد نیاز، حضور/عدم‌حضور و صفحه‌ی عمومی بیمار به‌جای کاغذ منشی.',
    group: 'درمان و کلینیک',
    icon: 'CalendarClock',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    dependsOn: ['clinicPatients'],
    featureFlag: 'featureClinicAppointments',
    nav: {
      href: '/dashboard/business/clinic-appointments',
      label: 'نوبت‌ها',
      icon: 'CalendarClock',
    },
    publicRoutes: ['/visit'],
    capabilities: [
      'تاریخ مراجعه‌ی بعدی',
      'موارد مورد نیاز و آمادگی',
      'ثبت حضور و تأیید بیمار',
    ],
  },
  {
    key: 'cardToCard',
    label: 'پرداخت کارت به کارت',
    description:
      'دریافت کارت به کارت از مشتری نهایی: آپلود رسید، صف تأیید و رد توسط مدیر کسب‌وکار.',
    group: 'پرداخت و فروش',
    icon: 'CreditCard',
    defaultEnabled: false,
    billable: true,
    enforced: true,
    featureFlag: 'featureCardToCard',
    nav: {
      href: '/dashboard/business/card-to-card',
      label: 'کارت به کارت',
      icon: 'CreditCard',
    },
    capabilities: [
      'شماره کارت و اطلاعات واریز',
      'آپلود رسید توسط مشتری',
      'تأیید یا رد رسید توسط مدیر',
    ],
  },
];

export const INDUSTRY_PACKAGES: IndustryPackageDefinition[] = [
  {
    key: 'generalBusiness',
    label: 'کسب‌وکار عمومی',
    description: 'بسته‌ی پایه برای هر کسب‌وکاری که هنوز صنف مشخصی انتخاب نکرده است.',
    modules: ['businessCards', 'biolinks', 'feeds', 'crm'],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'dailyRental',
    label: 'اقامت و سفر — اجاره روزانه',
    description:
      'برای مالکان اقامتگاه، ویلا، آپارتمان و سوئیت که رزرو روزانه می‌پذیرند.',
    available: true,
    modules: [
      'accommodationRental',
      'accommodationReservations',
      'accommodationChannels',
      'cardToCard',
      'crm',
      'businessCards',
      'biolinks',
    ],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'foodService',
    label: 'رستوران و کافه',
    description: 'بسته‌ی آماده برای رستوران، کافه و سفارش غذا (ماژول‌های تخصصی در آینده).',
    modules: ['businessCards', 'biolinks', 'feeds', 'crm'],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'retail',
    label: 'فروشگاه و خرده‌فروشی',
    description:
      'برای فروشگاه‌ها و خرده‌فروشی‌ها: کاتالوگ محصول، سفارش، انبار، مشتریان و پرداخت کارت به کارت.',
    available: true,
    modules: [
      'retailCatalog',
      'retailOrders',
      'retailInventory',
      'retailReports',
      'cardToCard',
      'crm',
      'businessCards',
      'biolinks',
    ],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'buildingManagement',
    label: 'مدیریت ساختمان',
    description:
      'برای مدیران ساختمان: واحدها و ساکنان، صدور شارژ، تطبیق کارت‌به‌کارت، حسابداری صندوق و پیگیری خرابی‌ها.',
    available: true,
    modules: [
      'buildingUnits',
      'buildingCharges',
      'buildingFinance',
      'buildingMaintenance',
      'cardToCard',
      'crm',
      'businessCards',
      'biolinks',
    ],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'realEstate',
    label: 'مشاورین املاک',
    description:
      'برای دفاتر املاک: بانک فایل، کنترل تکراری، تقاضای مشتری، بازدید و مذاکره، قرارداد و کمیسیون، و داشبورد عملکرد.',
    available: true,
    modules: [
      'propertyFiles',
      'propertyCrm',
      'propertyVisits',
      'propertyFinance',
      'propertyReports',
      'crm',
      'cardToCard',
      'businessCards',
      'biolinks',
    ],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'education',
    label: 'مربیان و آموزشگاه',
    description:
      'برای مربیان ورزشی/هنری/موسیقی و آموزشگاه‌ها: کلاس و ظرفیت، پرونده‌ی هنرجو، حضور و جبرانی، شهریه و اقساط، برنامه و پیشرفت، هزینه/سود و تسویه‌ی مربی.',
    available: true,
    modules: [
      'eduClasses',
      'eduStudents',
      'eduAttendance',
      'eduTuition',
      'eduFinance',
      'eduReports',
      'crm',
      'cardToCard',
      'businessCards',
      'biolinks',
    ],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'healthcare',
    label: 'درمان و کلینیک',
    description:
      'برای پزشکان، مطب‌ها و کلینیک‌ها: پرونده‌ی بیمار، نوبت و تاریخ مراجعه‌ی بعدی، موارد مورد نیاز و ثبت حضور؛ به‌همراه صفحه‌ی عمومی بیمار که جای کاغذ منشی را می‌گیرد.',
    available: true,
    modules: [
      'clinicPatients',
      'clinicAppointments',
      'crm',
      'cardToCard',
      'businessCards',
      'biolinks',
    ],
    defaultModules: ['businessCards', 'biolinks'],
  },
  {
    key: 'professionalServices',
    label: 'خدمات تخصصی',
    description: 'برای مشاوران، پزشکان، وکلا و سایر خدمات حرفه‌ای.',
    modules: ['businessCards', 'biolinks', 'feeds', 'crm'],
    defaultModules: ['businessCards', 'biolinks'],
  },
];

/**
 * Category-name keywords that map a user-facing «دسته‌بندی کسب‌وکار» to one of
 * the purchasable industry packages. Only `available` packages are matched, so
 * a category whose management has not been built yet falls back to the base
 * workspace and no management option is offered in onboarding.
 */
const INDUSTRY_CATEGORY_KEYWORDS: Record<string, string[]> = {
  dailyRental: ['اقامت', 'اجاره', 'ویلا', 'سوئیت', 'هتل', 'اقامتگاه', 'مسافرخانه'],
  retail: ['فروشگاه', 'خرده', 'سوپرمارکت', 'مغازه'],
  foodService: ['رستوران', 'کافه', 'غذا', 'فست'],
  healthcare: [
    'پزشک',
    'درمان',
    'کلینیک',
    'مطب',
    'دندان',
    'بیمارستان',
    'سلامت',
    'فیزیوتراپی',
    'پرستار',
    'ماما',
  ],
  professionalServices: ['خدمات', 'مشاور', 'پزشک', 'وکیل', 'مهندس'],
};

export function industryKeyForCategoryName(name: string): string {
  const normalized = name.replace(/\s+/g, ' ').trim();
  if (!normalized) return 'generalBusiness';
  for (const industry of INDUSTRY_PACKAGES) {
    if (!industry.available) continue;
    const keywords = INDUSTRY_CATEGORY_KEYWORDS[industry.key] ?? [industry.label];
    if (keywords.some((keyword) => normalized.includes(keyword))) {
      return industry.key;
    }
  }
  return 'generalBusiness';
}

const MODULE_BY_KEY = new Map(BUSINESS_MODULES.map((item) => [item.key, item]));
const INDUSTRY_BY_KEY = new Map(INDUSTRY_PACKAGES.map((item) => [item.key, item]));

export function getBusinessModule(key: string): BusinessModuleDefinition | undefined {
  return MODULE_BY_KEY.get(key);
}

export function getIndustryPackage(
  key: string,
): IndustryPackageDefinition | undefined {
  return INDUSTRY_BY_KEY.get(key);
}

/**
 * Expand a set of module keys with their dependencies, preserving registry
 * order. Used both when adopting an industry package and when enabling one
 * module from the panel.
 */
export function withDependencies(keys: Iterable<string>): string[] {
  const wanted = new Set<string>();
  const visit = (key: string) => {
    if (wanted.has(key)) return;
    const definition = getBusinessModule(key);
    if (!definition) return;
    for (const dependency of definition.dependsOn ?? []) visit(dependency);
    wanted.add(key);
  };
  for (const key of keys) visit(key);
  return BUSINESS_MODULES.filter((item) => wanted.has(item.key)).map(
    (item) => item.key,
  );
}

/** Modules (and dependencies) enabled by default for an industry package. */
export function defaultModulesForIndustry(industryKey: string): string[] {
  const industry = getIndustryPackage(industryKey);
  return withDependencies(industry?.defaultModules ?? []);
}
