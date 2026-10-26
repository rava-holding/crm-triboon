/* ------------------------------------------------------------------ *
 *  تریبون — داده‌های نمونهٔ پروتوتایپ (Mock)
 * ------------------------------------------------------------------ */

export type Stage =
  | "discovered"
  | "assigned"
  | "contacted"
  | "negotiating"
  | "verbal"
  | "won"
  | "lost";

export interface StageMeta {
  key: Stage;
  label: string;
  short: string;
  color: string;
  bg: string;
  border: string;
  hint: string;
}

export const STAGES: StageMeta[] = [
  {
    key: "discovered",
    label: "کشف‌شده",
    short: "کشف",
    color: "#004557",
    bg: "rgba(0,69,87,0.06)",
    border: "rgba(0,69,87,0.18)",
    hint: "خودکار توسط موتور کشف پیدا شده و هنوز بازبینی نشده",
  },
  {
    key: "assigned",
    label: "تخصیص‌یافته",
    short: "تخصیص",
    color: "#0b3d59",
    bg: "rgba(11,61,89,0.07)",
    border: "rgba(11,61,89,0.2)",
    hint: "کارشناس مالک شده، در صف تماس اول",
  },
  {
    key: "contacted",
    label: "تماس اول",
    short: "تماس",
    color: "#3d6b8c",
    bg: "rgba(61,107,140,0.09)",
    border: "rgba(61,107,140,0.24)",
    hint: "ارتباط برقرار شده، منتظر پاسخ / نیاز به پیگیری",
  },
  {
    key: "negotiating",
    label: "مذاکره",
    short: "مذاکره",
    color: "#d97706",
    bg: "rgba(245,158,11,0.12)",
    border: "rgba(217,119,6,0.28)",
    hint: "شرایط تهاتر در حال چانه‌زنی است",
  },
  {
    key: "verbal",
    label: "توافق شفاهی",
    short: "شفاهی",
    color: "#c8193f",
    bg: "rgba(200,25,63,0.08)",
    border: "rgba(200,25,63,0.26)",
    hint: "سر عدد توافق شده‌اید، پیش‌فاکتور/تأیید نهایی مانده",
  },
  {
    key: "won",
    label: "توافق نهایی",
    short: "موفق",
    color: "#008a76",
    bg: "rgba(0,138,118,0.1)",
    border: "rgba(0,138,118,0.28)",
    hint: "قرارداد تهاتر بسته شده و در لیست تهاتر ثبت شد",
  },
  {
    key: "lost",
    label: "ناموفق",
    short: "ناموفق",
    color: "#e11d48",
    bg: "rgba(225,29,72,0.08)",
    border: "rgba(225,29,72,0.24)",
    hint: "با دلیل ثبت‌شده بسته شد — برای حافظهٔ سازمانی",
  },
];

export const stageMeta = (s: Stage): StageMeta => STAGES.find((x) => x.key === s)!;

export const DISCOVERY_STEPS = [
  { key: "parse", label: "تحلیل متن نیاز با مدل زبانی", detail: "استخراج کالا، برند، کمیت و شهر" },
  { key: "web", label: "جست‌وجوی وب و نمایشگاه‌ها", detail: "منابع عمومی، دایرکتوری‌ها، سایت‌ها" },
  { key: "enrich", label: "غنی‌سازی اطلاعات تماس", detail: "تلفن، ایمیل، اینستاگرام، نفر کلیدی" },
  { key: "crm", label: "تطبیق با CRM تریبون", detail: "۶۰۹ سایت و ۱٬۸۶۴ تماس تاریخی" },
  { key: "score", label: "امتیازدهی و اولویت‌بندی", detail: "میانگین موزون سیگنال‌ها" },
];

/* ---------------------------- نیاز تهاتر ---------------------------- */

export interface BarterRequest {
  id: string;
  code: string;
  title: string;
  category: string;
  icon: string;
  quantity: string;
  unit: string;
  city: string;
  valueEstimate: number;
  neededBy: string;
  offer: string;
  offerDetail: string;
  status: "draft" | "discovering" | "sourcing" | "closed";
  owner: string;
  createdAt: string;
  matched: number;
  converted: number;
  description: string;
  mustHave: string[];
}

export const REQUESTS: BarterRequest[] = [
  {
    id: "r1",
    code: "BR-1405-018",
    title: "میکروفون بی‌سیم کنفرانسی (۴ ست)",
    category: "تجهیزات صوتی و تصویری",
    icon: "mic",
    quantity: "۴",
    unit: "ست",
    city: "تهران",
    valueEstimate: 320_000_000,
    neededBy: "۱۵ آبان ۱۴۰۵",
    offer: "تبلیغات در شبکهٔ اجتماعی تریبون",
    offerDetail: "۳ پست + ۲ استوری · ارزش تخمینی ۳۶۰ میلیون تومان",
    status: "sourcing",
    owner: "م. رضایی",
    createdAt: iso(6),
    matched: 9,
    converted: 1,
    description:
      "برای استودیوی پادکست شرکتی. اولویت با برندهای Shure و Sennheiser، گارانتی رسمی و سرویس دوره‌ای الزامی است.",
    mustHave: ["فاکتور رسمی", "گارانتی ۲۴ ماهه", "تحویل حضوری تهران"],
  },
  {
    id: "r2",
    code: "BR-1405-021",
    title: "تور استانبول — ۵ شب / ۱۲ نفر",
    category: "خدمات گردشگری",
    icon: "plane",
    quantity: "۱۲",
    unit: "نفر",
    city: "تهران",
    valueEstimate: 780_000_000,
    neededBy: "۱۰ آذر ۱۴۰۵",
    offer: "بستهٔ تبلیغاتی Influencer",
    offerDetail: "۲ اینفلوئنسر travel + گزارش تصویری سفر",
    status: "sourcing",
    owner: "س. کاظمی",
    createdAt: iso(4),
    matched: 6,
    converted: 0,
    description: "سفر تیم محتوا برای تولید ویدیو. پرواز مستقیم، هتل ۴ ستاره با صبحانه، راهنمای فارسی‌زبان.",
    mustHave: ["بیمهٔ مسافرتی", "پرواز مستقیم", "لغو رایگان تا ۷ روز"],
  },
  {
    id: "r3",
    code: "BR-1405-016",
    title: "گوشت چرخ‌کرده صنعتی — ۲ تن",
    category: "مواد غذایی پروتئینی",
    icon: "beef",
    quantity: "۲",
    unit: "تن",
    city: "کرج",
    valueEstimate: 410_000_000,
    neededBy: "۲ آبان ۱۴۰۵",
    offer: "تبلیغات در اپ تاکسی‌های غذایی همکار",
    offerDetail: "بنر هوم + پوش‌نوتیفیکیشن ۳۰ روزه",
    status: "sourcing",
    owner: "م. رضایی",
    createdAt: iso(11),
    matched: 7,
    converted: 2,
    description: "تأمین ماهانه برای رستوران‌های همکار شبکه. باید دامنهٔ بهداشتی و مجوز سازمان دامپزشکی داشته باشد.",
    mustHave: ["مجوز دامپزشکی", "زنجیرهٔ سرد", "تحویل هفتگی"],
  },
  {
    id: "r4",
    code: "BR-1405-023",
    title: "غرفه‌سازی و پارتیشن نمایشگاهی",
    category: "نمایشگاه و سازه",
    icon: "booth",
    quantity: "۱",
    unit: "پروژه",
    city: "تهران",
    valueEstimate: 265_000_000,
    neededBy: "۲۸ آبان ۱۴۰۵",
    offer: "اسپانسر.showMessage نمایشگاه",
    offerDetail: "معرفی برند تریبون روی سکو + بومرنگ",
    status: "discovering",
    owner: "ا. شجاعی",
    createdAt: iso(1),
    matched: 4,
    converted: 0,
    description: "غرفهٔ ۳۶ متری در نمایشگاه صنایع خلاق. طراحی، اجرا و نگهداری در طول رویداد.",
    mustHave: ["طراحی سه‌بعدی", "اجارهٔ سازه", "برچسب a-کلاس"],
  },
];

/* --------------------------- تأمین‌کننده‌ها --------------------------- */

export interface Supplier {
  id: string;
  name: string;
  category: string;
  city: string;
  since: number; // سال شروع فعالیت
  phone: string;
  website: string;
  instagram: string;
  contact: { name: string; role: string };
  products: string[];
  forRequests: string[];
  score: number;
  signals: {
    crm: boolean;
    site: boolean;
    phone: boolean;
    import: boolean;
    certificate: boolean;
  };
  crmCalls: number;
  crmLastDeal?: number;
  crmNote?: string;
  why: string[];
  tags: string[];
  enrichSources: string[];
}

export const SUPPLIERS: Supplier[] = [
  {
    id: "s1",
    name: "آوانگار صوت",
    category: "تجهیزات صوتی حرفه‌ای",
    city: "تهران · خیابان جمهوری",
    since: 1391,
    phone: "021-6676 4120",
    website: "avangar-sound.ir",
    instagram: "@avangar.sound",
    contact: { name: "امیر پناهی", role: "مدیر فروش سازمانی" },
    products: ["میکروفون بی‌سیم", "میکسر دیجیتال", "سیستم کنفرانس", "اسپیکر خطی"],
    forRequests: ["r1"],
    score: 94,
    signals: { crm: true, site: true, phone: true, import: true, certificate: true },
    crmCalls: 14,
    crmLastDeal: 185_000_000,
    crmNote: "دو تهاتر موفق در ۱۴۰۴ · پرداخت‌ها به‌موقع",
    why: [
      "تطبیق کامل با ۱۴ تماس تاریخی در CRM",
      "تاریخچهٔ تهاتر موفق با مبلغ ۱۸۵ میلیون تومان",
      "نمایندگی رسمی Shure در ایران",
      "وب‌سایت فعال با قیمت‌گذاری شفاف",
    ],
    tags: ["CRM ✓", "نمایندگی رسمی", "تهاتر قبلی"],
    enrichSources: ["CRM تریبون", "وب‌سایت", "اینستاگرام", "ثبت شرکت"],
  },
  {
    id: "s2",
    name: "هیراد акуستیک",
    category: "فروش و اجاره تجهیزات صوتی",
    city: "تهران · ونک",
    since: 1396,
    phone: "021-8877 3091",
    website: "hiradacoustic.com",
    instagram: "@hirad.acoustic",
    contact: { name: "نگار سلطانی", role: "کارشناس فروش" },
    products: ["میکروفون بی‌سیم", "اجاره تجهیزات", "آکوستیک استودیو"],
    forRequests: ["r1"],
    score: 87,
    signals: { crm: true, site: true, phone: true, import: false, certificate: true },
    crmCalls: 3,
    why: [
      "۳ تماس قبلی، بدون توافق (قیمت)",
      "امکان اجاره به‌جای خرید — کاهش ارزش تهاتر",
      "پاسخ‌گویی سریع در تماس‌های قبلی",
    ],
    tags: ["CRM ✓", "اجاره هم دارد"],
    enrichSources: ["CRM تریبون", "وب‌سایت"],
  },
  {
    id: "s3",
    name: "آرکا سیستم‌های صوتی",
    category: "راهکارهای کنفرانس و سالن",
    city: "تهران · سعادت‌آباد",
    since: 1388,
    phone: "021-2245 7788",
    website: "arka-av.ir",
    instagram: "@arka.av",
    contact: { name: "بهزاد مهرابی", role: "مدیرعامل" },
    products: ["سیستم کنفرانس", "میکروفون بی‌سیم", "اتاق کنفرانس"],
    forRequests: ["r1"],
    score: 81,
    signals: { crm: false, site: true, phone: true, import: true, certificate: true },
    crmCalls: 0,
    why: [
      "پروژه‌های سازمانی مشابه در کارنامه (۱۲ مورد)",
      "نمایندگی Sennheiser",
      "بدون سابقه در CRM — نیاز به اعتبارسنجی اولیه",
    ],
    tags: ["جدید", "پروژهٔ سازمانی"],
    enrichSources: ["وب‌سایت", "گوگل مپ", "مقالات صنعت"],
  },
  {
    id: "s4",
    name: "سماتو تجارت",
    category: "واردات تجهیزات صوتی-تصویری",
    city: "تهران · میدان توحید",
    since: 1384,
    phone: "021-6690 2244",
    website: "samato-trade.com",
    instagram: "@samato.trade",
    contact: { name: "کاوه رستمی", role: "مدیر بازرگانی" },
    products: ["میکروفون بی‌سیم", "پروژکتور", "نمایشگر LED"],
    forRequests: ["r1"],
    score: 76,
    signals: { crm: true, site: true, phone: true, import: true, certificate: false },
    crmCalls: 6,
    crmLastDeal: 92_000_000,
    why: [
      "واردات مستقیم — قیمت بهتر در خرید عمده",
      "۶ تماس قبلی، یک تهاتر نیمه‌موفق",
      "ریسک: تأخیر در تحویل در پروژهٔ قبلی",
    ],
    tags: ["CRM ✓", "واردات مستقیم", "ریسک تحویل"],
    enrichSources: ["CRM تریبون", "سامانه گمرک", "وب‌سایت"],
  },
  {
    id: "s5",
    name: "تیونیکس ترابر",
    category: "توزیع تجهیزات صوتی",
    city: "البرز · فردیس",
    since: 1399,
    phone: "026-3455 1900",
    website: "tunixtaraber.ir",
    instagram: "@tunix.taraber",
    contact: { name: "رضا فتحی", role: "فروش" },
    products: ["میکروفون بی‌سیم", "لوازم جانبی"],
    forRequests: ["r1"],
    score: 61,
    signals: { crm: false, site: false, phone: true, import: false, certificate: false },
    crmCalls: 0,
    why: [
      "قیمت‌گذاری رقابتی در بنرهای اینستاگرام",
      "بدون وب‌سایت فعال و بدون سابقه — امتیاز اعتماد پایین",
      "فقط تماس تلفنی؛ آدرس دفتر تأیید نشده",
    ],
    tags: ["نیاز به اعتبارسنجی"],
    enrichSources: ["اینستاگرام"],
  },
  {
    id: "s6",
    name: "سفرنامهٔ ایرانیان",
    category: "آژانس مسافرتی و تور",
    city: "تهران · میرداماد",
    since: 1389,
    phone: "021-2222 8844",
    website: "safarnameh.ir",
    instagram: "@safarnameh.tours",
    contact: { name: "شیرین موسوی", role: "مدیر محصول" },
    products: ["تور استانبول", "تور دبی", "ویزا", "بیمهٔ سفر"],
    forRequests: ["r2"],
    score: 91,
    signals: { crm: true, site: true, phone: true, import: false, certificate: true },
    crmCalls: 8,
    crmLastDeal: 140_000_000,
    crmNote: "همکار قدیمی — امکان اعتبار خرید",
    why: [
      "تخصص مستقیم روی تور استانبول (۳۸ گروه در سال)",
      "۸ تماس و یک توافق موفق در CRM",
      "پذیرش تهاتر تبلیغاتی در گذشته",
    ],
    tags: ["CRM ✓", "تهاتر قبلی", "تخصص مستقیم"],
    enrichSources: ["CRM تریبون", "وب‌سایت", "اینستاگرام"],
  },
  {
    id: "s7",
    name: "رهسپار جهانگردی",
    category: "تور خارجی و پرواز",
    city: "اصفهان · چهارباغ",
    since: 1394,
    phone: "031-3660 1122",
    website: "rahsafar.travel",
    instagram: "@rahsafar.travel",
    contact: { name: "مهدی زمانی", role: "مدیر فروش" },
    products: ["تور استانبول", "پرواز چارتر", "هتل"],
    forRequests: ["r2"],
    score: 78,
    signals: { crm: false, site: true, phone: true, import: false, certificate: true },
    crmCalls: 0,
    why: ["نرخ رضایت ۴٫۶ از ۵ در نظرسنجی‌های عمومی", "پرواز چارتر با قیمت رقابتی", "بدون سابقهٔ CRM"],
    tags: ["جدید", "امتیاز رضایت بالا"],
    enrichSources: ["وب‌سایت", "گوگل مپ"],
  },
  {
    id: "s8",
    name: "البرز گشت اکباتان",
    category: "خدمات سفر سازمانی",
    city: "تهران · اکباتان",
    since: 1386,
    phone: "021-4477 0099",
    website: "alborzgasht.com",
    instagram: "@alborzgasht",
    contact: { name: "فرزاد کیانی", role: "مدیرعامل" },
    products: ["سفر سازمانی", "تور استانبول", "MICE"],
    forRequests: ["r2"],
    score: 72,
    signals: { crm: true, site: true, phone: true, import: false, certificate: true },
    crmCalls: 2,
    why: ["تجربهٔ سفرهای شرکتی برای تیم‌های ۱۰+ نفره", "۲ تماس قبلی بدون نتیجه", "پاسخ ایمیل کند"],
    tags: ["CRM ✓", "سفر سازمانی"],
    enrichSources: ["CRM تریبون", "وب‌سایت", "لینکدین"],
  },
  {
    id: "s9",
    name: "سبزدانه پروتئین",
    category: "تأمین پروتئین صنعتی",
    city: "کرج · شهرک صنعتی",
    since: 1393,
    phone: "026-3499 7700",
    website: "sabzedaneh.protein",
    instagram: "@sabzedaneh.protein",
    contact: { name: "حسین رجبی", role: "مدیر بازرگانی" },
    products: ["گوشت چرخ‌کرده", "مرغ", "سوسیس و کالباس"],
    forRequests: ["r3"],
    score: 96,
    signals: { crm: true, site: true, phone: true, import: false, certificate: true },
    crmCalls: 22,
    crmLastDeal: 310_000_000,
    crmNote: "بهترین تأمین‌کنندهٔ ۱۴۰۴ از نظر کیفیت",
    why: [
      "۲۲ تماس و ۳ توافق موفق — بالاترین نرخ تبدیل شبکه",
      "مجوز کامل سازمان دامپزشکی و زنجیرهٔ سرد اختصاصی",
      "امکان تحویل هفتگی و اسلات منظم",
    ],
    tags: ["CRM ✓", "تأمین‌کنندهٔ طلایی", "مجوز کامل"],
    enrichSources: ["CRM تریبون", "سامانه دامپزشکی", "وب‌سایت"],
  },
  {
    id: "s10",
    name: "پاکان پروتئین",
    category: "دام و طیور",
    city: "تهران · بازار پروتئین",
    since: 1390,
    phone: "021-3355 6677",
    website: "pakan-protein.ir",
    instagram: "@pakan.protein",
    contact: { name: "سعید احمدی", role: "فروش عمده" },
    products: ["گوشت چرخ‌کرده", "گوشت راسته"],
    forRequests: ["r3"],
    score: 83,
    signals: { crm: true, site: true, phone: true, import: false, certificate: true },
    crmCalls: 9,
    crmLastDeal: 120_000_000,
    why: ["قیمت عمدهٔ رقابتی", "۹ تماس قبلی و یک توافق", "ریسک: نوسان قیمت هفتگی"],
    tags: ["CRM ✓", "قیمت رقابتی"],
    enrichSources: ["CRM تریبون", "وب‌سایت"],
  },
  {
    id: "s11",
    name: "دامپروری امید جان",
    category: "تولید و دامداری",
    city: "قزوین · البرز",
    since: 1382,
    phone: "028-3366 4488",
    website: "omidjan-dam.ir",
    instagram: "-",
    contact: { name: "یاسر کریمی", role: "مالک" },
    products: ["گوشت چرخ‌کرده", "بره"],
    forRequests: ["r3"],
    score: 64,
    signals: { crm: false, site: true, phone: true, import: false, certificate: false },
    crmCalls: 0,
    why: ["قیمت مزرعه‌ای — حاشیهٔ سود بالاتر", "بدون مجوز صنعتی برای رستوران‌ها", "ظرفیت محدود"],
    tags: ["نیاز به اعتبارسنجی", "قیمت پایین"],
    enrichSources: ["وب‌سایت", "ثبت شرکت"],
  },
  {
    id: "s12",
    name: "غرفه‌سازان پارس",
    category: "طراحی و اجرای غرفه",
    city: "تهران · نمایشگاه بین‌المللی",
    since: 1387,
    phone: "021-8890 5511",
    website: "parsbooth.ir",
    instagram: "@pars.booth",
    contact: { name: "آرش دهقان", role: "مدیر پروژه" },
    products: ["غرفهٔ نمایشگاهی", "پارتیشن", "سازهٔ موقت"],
    forRequests: ["r4"],
    score: 89,
    signals: { crm: true, site: true, phone: true, import: true, certificate: true },
    crmCalls: 5,
    crmLastDeal: 74_000_000,
    why: ["اجرا در ۴۰+ نمایشگاه داخلی", "امکان اجارهٔ سازه به‌جای خرید", "۵ تماس و یک توافق قبلی"],
    tags: ["CRM ✓", "سابقهٔ اجرا"],
    enrichSources: ["CRM تریبون", "وب‌سایت", "کاتالوگ نمایشگاه"],
  },
  {
    id: "s13",
    name: "آرتا سازه",
    category: "سازه‌های نمایشگاهی مودولار",
    city: "تهران · شهرک چیتگر",
    since: 1397,
    phone: "021-4499 3300",
    website: "artasazeh.com",
    instagram: "@arta.sazeh",
    contact: { name: "الهام نوری", role: "طراح ارشد" },
    products: ["پارتیشن", "غرفهٔ مودولار", "استند تبلیغاتی"],
    forRequests: ["r4"],
    score: 80,
    signals: { crm: false, site: true, phone: true, import: true, certificate: true },
    crmCalls: 0,
    why: ["طراحی سه‌بعدی رایگان در فاز پیش‌فاکتور", "زمان تحویل ۱۸ روز", "بدون سابقهٔ CRM"],
    tags: ["جدید", "طراحی رایگان"],
    enrichSources: ["وب‌سایت", "اینستاگرام", "گوگل مپ"],
  },
  {
    id: "s14",
    name: "چاپ و تبلیغات نگین",
    category: "چاپ دیجیتال و بسته‌بندی",
    city: "تهران · شادمان",
    since: 1392,
    phone: "021-6644 2121",
    website: "negin-print.ir",
    instagram: "@negin.print",
    contact: { name: "پوریا صادقی", role: "مدیر فروش" },
    products: ["استند تبلیغاتی", "رول‌آپ", "چاپ بوم"],
    forRequests: ["r4", "r1"],
    score: 68,
    signals: { crm: true, site: true, phone: true, import: false, certificate: false },
    crmCalls: 4,
    why: ["مکمل خوب برای بستهٔ تبلیغاتی غرفه", "۴ تماس قبلی", "حاشیهٔ کمیسیون پایین"],
    tags: ["CRM ✓", "مکمل"],
    enrichSources: ["CRM تریبون", "وب‌سایت"],
  },
];

/* ------------------------------ پایپ‌لاین ------------------------------ */

export type ActivityKind = "call" | "note" | "stage" | "task" | "system" | "email";

export interface Activity {
  id: string;
  kind: ActivityKind;
  title: string;
  detail?: string;
  at: string;
  by: string;
  outcome?: "positive" | "neutral" | "negative";
}

export interface Lead {
  id: string;
  requestId: string;
  supplierId: string;
  stage: Stage;
  owner: string;
  priority: "high" | "medium" | "low";
  value: number;
  createdAt: string;
  stageSince: string;
  attempts: number;
  nextAction?: string;
  nextActionAt?: string;
  activities: Activity[];
  outcome?: {
    kind: "won" | "lost";
    value?: number;
    reasons?: string[];
    note?: string;
    at: string;
  };
}

export const OWNERS = [
  { name: "مهدی رضایی", short: "م. رضایی", color: "#c8193f" },
  { name: "سارا کاظمی", short: "س. کاظمی", color: "#0b3d59" },
  { name: "امید شجاعی", short: "ا. شجاعی", color: "#008a76" },
];

export const LOST_REASONS = [
  "قیمت / حاشیهٔ تهاتر",
  "انبار خالی یا عدم موجودی",
  "بدون علاقه به تهاتر (نقدی می‌خواهد)",
  "زمان تحویل مناسب نبود",
  "شراکت با رقیب",
  "بدون پاسخ پس از ۳ تماس",
  "مشکل اعتبارسنجی",
];

export const LEADS: Lead[] = [
  {
    id: "l1",
    requestId: "r1",
    supplierId: "s1",
    stage: "verbal",
    owner: "مهدی رضایی",
    priority: "high",
    value: 320_000_000,
    createdAt: iso(6),
    stageSince: iso(1),
    attempts: 3,
    nextAction: "ارسال پیش‌فاکتور رسمی و دریافت امضا",
    nextActionAt: iso(-1),
    activities: [
      act(6, "system", "کشف خودکار", "امتیاز ۹۴ · تطبیق با CRM تریبون", "موتور کشف"),
      act(5, "stage", "انتقال به تخصیص‌یافته", "مالک: مهدی رضایی", "مهدی رضایی"),
      act(4, "call", "تماس اول — امیر پناهی", "علاقه‌مند، درخواست پرس‌لیست", "مهدی رضایی", "positive"),
      act(3, "email", "ارسال پرس‌لیست و شرایط تهاتر", "بستهٔ ۳ پست + ۲ استوری", "مهدی رضایی"),
      act(1, "call", "مذاکره — تخفیف ۸٪", "توافق شفاهی روی ۳۲۰ میلیون", "مهدی رضایی", "positive"),
      act(1, "stage", "انتقال به توافق شفاهی", undefined, "مهدی رضایی"),
    ],
  },
  {
    id: "l2",
    requestId: "r1",
    supplierId: "s2",
    stage: "negotiating",
    owner: "سارا کاظمی",
    priority: "medium",
    value: 290_000_000,
    createdAt: iso(5),
    stageSince: iso(2),
    attempts: 2,
    nextAction: "پیگیری پیشنهاد اجاره به‌جای خرید",
    nextActionAt: iso(-2),
    activities: [
      act(5, "system", "کشف خودکار", "امتیاز ۸۷", "موتور کشف"),
      act(4, "stage", "انتقال به تخصیص‌یافته", "مالک: سارا کاظمی", "سارا کاظمی"),
      act(3, "call", "تماس اول — نگار سلطانی", "پاسخ مثبت، درخواست استعلام قیمت", "سارا کاظمی", "positive"),
      act(2, "note", "ارسال سناریوی اجاره", "اجاره ۴ ست برای ۶ ماه = ۱۹۰ میلیون", "سارا کاظمی"),
    ],
  },
  {
    id: "l3",
    requestId: "r1",
    supplierId: "s3",
    stage: "contacted",
    owner: "مهدی رضایی",
    priority: "medium",
    value: 340_000_000,
    createdAt: iso(3),
    stageSince: iso(2),
    attempts: 1,
    nextAction: "تماس مجدد سه‌شنبه ساعت ۱۱",
    nextActionAt: iso(-3),
    activities: [
      act(3, "system", "کشف خودکار", "امتیاز ۸۱ · منبع: وب‌سایت و گوگل مپ", "موتور کشف"),
      act(2, "call", "تماس اول — پاسخگو نبود", "پیام صوتی ثبت شد", "مهدی رضایی", "neutral"),
    ],
  },
  {
    id: "l4",
    requestId: "r1",
    supplierId: "s5",
    stage: "discovered",
    owner: "—",
    priority: "low",
    value: 240_000_000,
    createdAt: iso(1),
    stageSince: iso(1),
    attempts: 0,
    activities: [act(1, "system", "کشف خودکار", "امتیاز ۶۱ · نیاز به اعتبارسنجی دستی", "موتور کشف")],
  },
  {
    id: "l5",
    requestId: "r2",
    supplierId: "s6",
    stage: "negotiating",
    owner: "سارا کاظمی",
    priority: "high",
    value: 780_000_000,
    createdAt: iso(4),
    stageSince: iso(2),
    attempts: 4,
    nextAction: "جلسهٔ آنلاین با مدیر محصول",
    nextActionAt: iso(-1),
    activities: [
      act(4, "system", "کشف خودکار", "امتیاز ۹۱ · همکار قدیمی CRM", "موتور کشف"),
      act(4, "stage", "انتقال به تخصیص‌یافته", "مالک: سارا کاظمی", "سارا کاظمی"),
      act(3, "call", "تماس اول — شیرین موسوی", "پذیرش تهاتر به‌شرط پوشش ویزا", "سارا کاظمی", "positive"),
      act(2, "call", "مذاکره — مبلغ و تاریخحرکت", "پیشنهاد ۵ شب با هتل ۴ ست", "سارا کاظمی", "neutral"),
      act(2, "note", "سناریوی اینفلوئنسر ارسال شد", undefined, "سارا کاظمی"),
    ],
  },
  {
    id: "l6",
    requestId: "r2",
    supplierId: "s7",
    stage: "assigned",
    owner: "امید شجاعی",
    priority: "medium",
    value: 720_000_000,
    createdAt: iso(2),
    stageSince: iso(1),
    attempts: 0,
    nextAction: "تماس اول — ساعت کاری ۱۰ تا ۱۷",
    nextActionAt: iso(-1),
    activities: [
      act(2, "system", "کشف خودکار", "امتیاز ۷۸", "موتور کشف"),
      act(1, "stage", "انتقال به تخصیص‌یافته", "مالک: امید شجاعی", "امید شجاعی"),
    ],
  },
  {
    id: "l7",
    requestId: "r2",
    supplierId: "s8",
    stage: "lost",
    owner: "سارا کاظمی",
    priority: "low",
    value: 700_000_000,
    createdAt: iso(4),
    stageSince: iso(1),
    attempts: 2,
    outcome: {
      kind: "lost",
      reasons: ["بدون پاسخ پس از ۳ تماس", "قیمت / حاشیهٔ تهاتر"],
      note: "دو ایمیل و سه تماس بدون پاسخ. در فصل پیک پاسخ نمی‌دهند؛ برای بهار بازبینی شود.",
      at: iso(1),
    },
    activities: [
      act(4, "system", "کشف خودکار", "امتیاز ۷۲", "موتور کشف"),
      act(3, "call", "تماس اول — منشی", "گفت تماس بگیرد، برنگشت", "سارا کاظمی", "neutral"),
      act(2, "email", "ایمیل پیگیری", undefined, "سارا کاظمی"),
      act(1, "stage", "بسته‌شدن با دلیل «بدون پاسخ»", "ریسک: از دست دادن ظرفیت پاییز", "سارا کاظمی", "negative"),
    ],
  },
  {
    id: "l8",
    requestId: "r3",
    supplierId: "s9",
    stage: "won",
    owner: "مهدی رضایی",
    priority: "high",
    value: 410_000_000,
    createdAt: iso(11),
    stageSince: iso(2),
    attempts: 5,
    nextAction: "تحویل هفتگی — پنجشنبه‌ها",
    nextActionAt: iso(-5),
    outcome: {
      kind: "won",
      value: 396_000_000,
      note: "قرارداد ۴ ماهه با تحویل هفتگی ۵۰۰ کیلو. کمیسیون ۳٪ در لیست تهاتر ثبت شد.",
      at: iso(2),
    },
    activities: [
      act(11, "system", "کشف خودکار", "امتیاز ۹۶ · تأمین‌کنندهٔ طلایی", "موتور کشف"),
      act(10, "stage", "انتقال به تخصیص‌یافته", "مالک: مهدی رضایی", "مهدی رضایی"),
      act(9, "call", "تماس اول — حسین رجبی", "موجود، اما قیمت بازار", "مهدی رضایی", "neutral"),
      act(7, "call", "مذاکره — قفل قیمت ۳ ماهه", "توافق روی ۱۹۸ هزار تومان کیلو", "مهدی رضایی", "positive"),
      act(5, "email", "ارسال پیش‌فاکتور", undefined, "مهدی رضایی"),
      act(2, "stage", "توافق نهایی ثبت شد", "مبلغ نهایی: ۳۹۶ میلیون تومان · کمیسیون ۳٪", "مهدی رضایی", "positive"),
    ],
  },
  {
    id: "l9",
    requestId: "r3",
    supplierId: "s10",
    stage: "contacted",
    owner: "مهدی رضایی",
    priority: "medium",
    value: 395_000_000,
    createdAt: iso(9),
    stageSince: iso(3),
    attempts: 2,
    nextAction: "استعلام قیمت هفتهٔ آینده",
    nextActionAt: iso(-2),
    activities: [
      act(9, "system", "کشف خودکار", "امتیاز ۸۳", "موتور کشف"),
      act(8, "stage", "انتقال به تخصیص‌یافته", "مالک: مهدی رضایی", "مهدی رضایی"),
      act(6, "call", "تماس اول — سعید احمدی", "قیمت بهتر از رقبا، نوسان هفتگی", "مهدی رضایی", "positive"),
      act(3, "call", "پیگیری قیمت", "هنوز لیست نهایی نفرستاده", "مهدی رضایی", "neutral"),
    ],
  },
  {
    id: "l10",
    requestId: "r3",
    supplierId: "s11",
    stage: "assigned",
    owner: "سارا کاظمی",
    priority: "low",
    value: 360_000_000,
    createdAt: iso(3),
    stageSince: iso(3),
    attempts: 0,
    nextAction: "بررسی مجوز دامپزشکی قبل از تماس",
    nextActionAt: iso(-1),
    activities: [
      act(3, "system", "کشف خودکار", "امتیاز ۶۴ · ریسک مجوز", "موتور کشف"),
      act(3, "stage", "انتقال به تخصیص‌یافته", "مالک: سارا کاظمی", "سارا کاظمی"),
    ],
  },
  {
    id: "l11",
    requestId: "r4",
    supplierId: "s12",
    stage: "contacted",
    owner: "امید شجاعی",
    priority: "high",
    value: 265_000_000,
    createdAt: iso(1),
    stageSince: iso(0),
    attempts: 1,
    nextAction: "دریافت طرح سه‌بعدی و برآورد",
    nextActionAt: iso(-2),
    activities: [
      act(1, "system", "کشف خودکار", "امتیاز ۸۹", "موتور کشف"),
      act(0, "call", "تماس اول — آرش دهقان", "درخواست نقشهٔ غرفه", "امید شجاعی", "positive"),
    ],
  },
  {
    id: "l12",
    requestId: "r4",
    supplierId: "s13",
    stage: "discovered",
    owner: "—",
    priority: "medium",
    value: 245_000_000,
    createdAt: iso(0),
    stageSince: iso(0),
    attempts: 0,
    activities: [act(0, "system", "کشف خودکار", "امتیاز ۸۰ · طراحی رایگان فاز پیش‌فاکتور", "موتور کشف")],
  },
  {
    id: "l13",
    requestId: "r1",
    supplierId: "s4",
    stage: "lost",
    owner: "مهدی رضایی",
    priority: "low",
    value: 300_000_000,
    createdAt: iso(5),
    stageSince: iso(2),
    attempts: 3,
    outcome: {
      kind: "lost",
      reasons: ["زمان تحویل مناسب نبود", "شراکت با رقیب"],
      note: "زمان تحویل ۶ هفته بود و به رویداد نمی‌رسید. به‌عنوان تأمین‌کنندهٔ پشتیبان ذخیره شد.",
      at: iso(2),
    },
    activities: [
      act(5, "system", "کشف خودکار", "امتیاز ۷۶", "موتور کشف"),
      act(4, "call", "تماس اول — کاوه رستمی", "قیمت خوب، اما موجودی ناقص", "مهدی رضایی", "neutral"),
      act(3, "call", "پیگیری موجودی", "۶ هفته زمان تحویل", "مهدی رضایی", "negative"),
      act(2, "stage", "بسته‌شدن با دلیل «زمان تحویل»", undefined, "مهدی رضایی", "negative"),
    ],
  },
  {
    id: "l14",
    requestId: "r3",
    supplierId: "s9",
    stage: "won",
    owner: "سارا کاظمی",
    priority: "medium",
    value: 180_000_000,
    createdAt: iso(20),
    stageSince: iso(8),
    attempts: 3,
    nextAction: "تمدید قرارداد فصل بعد",
    nextActionAt: iso(-12),
    outcome: {
      kind: "won",
      value: 172_000_000,
      note: "بستهٔ تهاتری دوم — تبلیغات در اپ همکاران.",
      at: iso(8),
    },
    activities: [
      act(20, "system", "کشف خودکار", "امتیاز ۹۶", "موتور کشف"),
      act(18, "call", "تماس اول", "مدیر بازرگانی", "سارا کاظمی", "positive"),
      act(12, "stage", "توافق نهایی ثبت شد", "مبلغ نهایی: ۱۷۲ میلیون تومان", "سارا کاظمی", "positive"),
    ],
  },
];

/* ------------------------------ کمکی‌ها ------------------------------ */

function iso(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(10, 30, 0, 0);
  return d.toISOString();
}

function act(
  daysAgo: number,
  kind: ActivityKind,
  title: string,
  detail?: string,
  by = "سیستم",
  outcome?: "positive" | "neutral" | "negative"
): Activity {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(11, 5, 0, 0);
  return { id: `a-${Math.random().toString(36).slice(2, 8)}`, kind, title, detail, at: d.toISOString(), by, outcome };
}

export const ACTIVITY_META: Record<ActivityKind, { label: string; color: string }> = {
  call: { label: "تماس", color: "#c8193f" },
  note: { label: "یادداشت", color: "#3d6b8c" },
  stage: { label: "وضعیت", color: "#0b3d59" },
  task: { label: "وظیفه", color: "#d97706" },
  system: { label: "سیستم", color: "#5b6472" },
  email: { label: "ایمیل", color: "#008a76" },
};

export const PRODUCT_CATEGORIES = [
  { key: "av", label: "تجهیزات صوتی و تصویری", icon: "mic", example: "میکروفون، میکسر، پروژکتور" },
  { key: "travel", label: "گردشگری و تور", icon: "plane", example: "تور خارجی، هتل، ویزا" },
  { key: "food", label: "مواد غذایی و پروتئین", icon: "beef", example: "گوشت، مرغ، لبنیات" },
  { key: "booth", label: "نمایشگاه و سازه", icon: "booth", example: "غرفه، پارتیشن، استند" },
  { key: "print", label: "چاپ و تبلیغات", icon: "print", example: "رول‌آپ، بوم، بسته‌بندی" },
  { key: "tech", label: "نرم‌افزار و IT", icon: "code", example: "CRM، هاست، اپ" },
  { key: "office", label: "مبلمان و تجهیزات اداری", icon: "chair", example: "صندلی، میز، پارتیشن اداری" },
  { key: "logistics", label: "حمل‌ونقل و لجستیک", icon: "truck", example: "باربری، سردخانه، پیک" },
];

export const CITY_OPTIONS = ["تهران", "کرج", "اصفهان", "مشهد", "شیراز", "تبریز", "قزوین", "بدون محدودیت"];

export const OFFER_TYPES = [
  { key: "media", label: "تبلیغات در رسانه‌های تریبون", detail: "پست، استوری، بنر اپ" },
  { key: "influencer", label: "بستهٔ اینفلوئنسر", detail: "معرفی توسط خالقان محتوا" },
  { key: "credit", label: "اعتبار خرید در شبکه", detail: "مصرف در اپ همکاران" },
  { key: "combo", label: "ترکیبی", detail: "ترکیب رسانه + اعتبار" },
];
