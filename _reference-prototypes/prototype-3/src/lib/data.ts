/* ─── مدل دادهٔ نمونهٔ تعاملی تریبون (دادهٔ مصنوعی واقع‌گرایانه) ─── */

export type ViewId = "dashboard" | "wizard" | "discovery" | "pipeline";

export type StageId =
  | "new"
  | "scheduled"
  | "awaiting"
  | "followup"
  | "negotiation"
  | "won"
  | "lost";

export interface Stage {
  id: StageId;
  title: string;
  hint: string;
  hex: string;
  soft: string;
}

export const STAGES: Stage[] = [
  { id: "new", title: "جدید", hint: "تأییدشده، آمادهٔ اولین تماس", hex: "#0b3d59", soft: "rgba(11,61,89,.09)" },
  { id: "scheduled", title: "برنامه‌ریزی تماس", hint: "زمان تماس مشخص شده", hex: "#3d6b8c", soft: "rgba(61,107,140,.09)" },
  { id: "awaiting", title: "در انتظار پاسخ", hint: "اولین تماس انجام شده", hex: "#004557", soft: "rgba(0,69,87,.09)" },
  { id: "followup", title: "پیگیری", hint: "چرخهٔ پیگیری فعال", hex: "#d97706", soft: "rgba(245,158,11,.12)" },
  { id: "negotiation", title: "مذاکره", hint: "تبادل شرایط و قیمت", hex: "#c8193f", soft: "rgba(200,25,63,.09)" },
  { id: "won", title: "توافق / موفق", hint: "ثبت‌شده در لیست تهاتر", hex: "#008a76", soft: "rgba(0,138,118,.1)" },
  { id: "lost", title: "ناموفق", hint: "بایگانی با دلیل ثبت‌شده", hex: "#e11d48", soft: "rgba(225,29,72,.08)" },
];

export const stageById = (id: StageId): Stage => STAGES.find((s) => s.id === id)!;

export const STAGE_FLOW: StageId[] = ["new", "scheduled", "awaiting", "followup", "negotiation", "won"];
export const nextStageOf = (id: StageId): StageId | null => {
  const i = STAGE_FLOW.indexOf(id);
  return i >= 0 && i < STAGE_FLOW.length - 1 ? STAGE_FLOW[i + 1] : null;
};

/* ─── درخواست تهاتر ─── */

export type RequestStatus = "discovery" | "pipeline" | "deal";

export interface BarterRequest {
  id: string;
  title: string;
  category: string;
  qty: number;
  unit: string;
  offerType: string;
  offerTitle: string;
  offerValue: number;
  offerNote?: string;
  deadline: string;
  locations: string[];
  supplierKind: string;
  minScore: number;
  priority: string;
  note: string;
  status: RequestStatus;
  created: string;
}

export const REQUEST_STATUS: Record<RequestStatus, { label: string; hex: string; soft: string }> = {
  discovery: { label: "در حال کشف", hex: "#3d6b8c", soft: "rgba(61,107,140,.1)" },
  pipeline: { label: "در پایپ‌لاین", hex: "#0b3d59", soft: "rgba(11,61,89,.1)" },
  deal: { label: "توافق", hex: "#008a76", soft: "rgba(0,138,118,.1)" },
};

export const CATEGORIES = [
  "تجهیزات صوتی و تصویری",
  "تور و سفر",
  "مواد غذایی",
  "دکوراسیون و پارتیشن",
  "چاپ و تبلیغات محیطی",
  "ملزومات اداری",
  "خدمات فناوری اطلاعات",
  "حمل‌ونقل و لجستیک",
];

export const OFFER_TYPES = ["فضای تبلیغاتی", "کالا", "خدمت", "اعتبار خرید", "ترکیبی"];
export const UNITS = ["عدد", "کیلوگرم", "متر", "جلد", "نفر-اٌقامت", "ساعت خدمت"];
export const DEADLINES = ["فوری — ۷۲ ساعت", "تا ۲ هفته", "تا ۱ ماه", "انعطاف‌پذیر"];
export const LOCATIONS = ["تهران", "البرز", "اصفهان", "خراسان", "فارس", "سراسری"];
export const SUPPLIER_KINDS = ["نمایندگی رسمی", "تولیدکننده", "عمده‌فروش", "مهم نیست"];
export const PRIORITIES = ["سرعت پاسخ", "کیفیت کالا", "قیمت بهینه"];

export const seedRequests: BarterRequest[] = [
  {
    id: "BR-1405-084",
    title: "میکروفون کاندنسر استودیویی",
    category: "تجهیزات صوتی و تصویری",
    qty: 40,
    unit: "عدد",
    offerType: "فضای تبلیغاتی",
    offerTitle: "۱۲ ماه بنر صفحهٔ اول تریبون + ۴ رپورتاژ",
    offerValue: 350_000_000,
    deadline: "تا ۲ هفته",
    locations: ["تهران", "سراسری"],
    supplierKind: "نمایندگی رسمی",
    minScore: 65,
    priority: "کیفیت کالا",
    note: "ترجیح: برند دارای گارانتی رسمی داخل کشور.",
    status: "discovery",
    created: "امروز — ۰۹:۴۰",
  },
  {
    id: "BR-1405-083",
    title: "بلیط تور کیش — ۳ شب اقامت",
    category: "تور و سفر",
    qty: 350,
    unit: "نفر-اٌقامت",
    offerType: "ترکیبی",
    offerTitle: "کمپین ویژهٔ زمستان + اعتبار خرید",
    offerValue: 900_000_000,
    deadline: "تا ۱ ماه",
    locations: ["سراسری"],
    supplierKind: "مهم نیست",
    minScore: 50,
    priority: "قیمت بهینه",
    note: "",
    status: "pipeline",
    created: "دیروز — ۱۶:۱۰",
  },
  {
    id: "BR-1405-082",
    title: "پارتیشن اداری شیشه‌ای سکوریت",
    category: "دکوراسیون و پارتیشن",
    qty: 120,
    unit: "متر",
    offerType: "فضای تبلیغاتی",
    offerTitle: "بیلبورد شهر + رپورتاژ",
    offerValue: 420_000_000,
    deadline: "تا ۱ ماه",
    locations: ["تهران"],
    supplierKind: "تولیدکننده",
    minScore: 65,
    priority: "کیفیت کالا",
    note: "نصب در محل مرکز تهران لازم است.",
    status: "pipeline",
    created: "سه‌شنبه — ۱۱:۰۰",
  },
  {
    id: "BR-1405-081",
    title: "گوشت گوساله بسته‌بندی‌شده",
    category: "مواد غذایی",
    qty: 800,
    unit: "کیلوگرم",
    offerType: "اعتبار خرید",
    offerTitle: "اعتبار خرید از شبکهٔ فروش تریبون",
    offerValue: 380_000_000,
    deadline: "تا ۲ هفته",
    locations: ["تهران", "البرز"],
    supplierKind: "تولیدکننده",
    minScore: 80,
    priority: "سرعت پاسخ",
    note: "",
    status: "pipeline",
    created: "شنبه — ۱۰:۲۰",
  },
  {
    id: "BR-1405-080",
    title: "چاپ سررسید و تقویم ۱۴۰۵",
    category: "چاپ و تبلیغات محیطی",
    qty: 2000,
    unit: "جلد",
    offerType: "کالا",
    offerTitle: "کالای معادل به انتخاب چاپخانه",
    offerValue: 300_000_000,
    deadline: "انعطاف‌پذیر",
    locations: ["تهران"],
    supplierKind: "مهم نیست",
    minScore: 50,
    priority: "قیمت بهینه",
    note: "",
    status: "deal",
    created: "هفتهٔ پیش",
  },
];

/* ─── کشف هوشمند: تأمین‌کننده‌ها ─── */

export type CrmState = "in-crm" | "past-deal" | "new";
export type Risk = "low" | "medium" | "high";

export interface Supplier {
  id: string;
  name: string;
  field: string;
  city: string;
  score: number;
  crm: CrmState;
  crmNote?: string;
  risk: Risk;
  sources: string[];
  contact: string;
  role: string;
  phone: string;
  site: string;
  founded: string;
  employees: string;
  pastBarter: number;
  verifiedAt: string;
  why: string;
}

export const CRM_LABEL: Record<CrmState, { label: string; hex: string; soft: string }> = {
  "in-crm": { label: "در CRM تریبون", hex: "#0b3d59", soft: "rgba(11,61,89,.09)" },
  "past-deal": { label: "توافق قبلی", hex: "#008a76", soft: "rgba(0,138,118,.1)" },
  new: { label: "کشف جدید", hex: "#c8193f", soft: "rgba(200,25,63,.09)" },
};

export const RISK_LABEL: Record<Risk, { label: string; hex: string; soft: string }> = {
  low: { label: "ریسک کم", hex: "#008a76", soft: "rgba(0,138,118,.1)" },
  medium: { label: "ریسک متوسط", hex: "#d97706", soft: "rgba(245,158,11,.14)" },
  high: { label: "ریسک بالا", hex: "#e11d48", soft: "rgba(225,29,72,.1)" },
};

export const suppliers: Supplier[] = [
  {
    id: "sup-01",
    name: "پارس‌صدا الکتروتک",
    field: "نمایندگی رسمی تجهیزات صوتی استودیویی",
    city: "تهران",
    score: 94,
    crm: "in-crm",
    crmNote: "آخرین تماس: شهریور — ۲ توافق در ۱۴۰۳",
    risk: "low",
    sources: ["وب‌گاه رسمی", "لیست صنفی", "مراجع CRM"],
    contact: "آقای حکمت‌پور",
    role: "مدیر فروش سازمانی",
    phone: "۰۲۱-۸۸۵۰۲۴۱۱",
    site: "parsseda.co.ir",
    founded: "۱۳۸۸",
    employees: "۲۵ تا ۵۰ نفر",
    pastBarter: 2,
    verifiedAt: "۲ ماه پیش",
    why: "موجودی فعلی میکروفون کاندنسر XLR در فهرست فروش دیده شد؛ در معاملهٔ قبل، تمایل به تهاتر با فضای تبلیغاتی اعلام کرده است.",
  },
  {
    id: "sup-02",
    name: "پخش فرانیک",
    field: "پخش رسمی صوت و آکوستیک حرفه‌ای",
    city: "تهران",
    score: 91,
    crm: "new",
    risk: "low",
    sources: ["وب‌گاه رسمی", "لیست صنفی"],
    contact: "خانم شریعتی",
    role: "مسئول بازرگانی",
    phone: "۰۲۱-۳۳۹۰۷۷۲۰",
    site: "faranik.com",
    founded: "۱۳۹۳",
    employees: "۱۰ تا ۲۵ نفر",
    pastBarter: 0,
    verifiedAt: "۳ هفته پیش",
    why: "عمق موجودی بالا در دستهٔ استودیویی و ارسال سررسید برای ۴۰+ عدد در صفحهٔ فروش عمده ثبت شده است.",
  },
  {
    id: "sup-03",
    name: "آواگستر یکتا",
    field: "عمده‌فروشی صوت و تجهیزات استودیو",
    city: "تهران",
    score: 88,
    crm: "in-crm",
    crmNote: "تماس نیمه‌تمام اردیبهشت — پیگیری نشد",
    risk: "low",
    sources: ["وب‌گاه رسمی", "شبکهٔ اجتماعی", "مراجع CRM"],
    contact: "آقای مقصودی",
    role: "مالک",
    phone: "۰۲۱-۶۶۷۰۱۲۸۸",
    site: "avayekta.ir",
    founded: "۱۳۷۹",
    employees: "۵۰ تا ۱۰۰ نفر",
    pastBarter: 1,
    verifiedAt: "۱ ماه پیش",
    why: "در تماس اردیبهشت به‌صراحت پذیرش تهاتر تبلیغاتی را مطرح کرد؛ فرصت پیگیری دوبارهٔ مناسب.",
  },
  {
    id: "sup-04",
    name: "مدیا ساوند سنتر",
    field: "فروشگاه تخصصی تجهیزات استودیویی",
    city: "تهران",
    score: 84,
    crm: "new",
    risk: "low",
    sources: ["وب‌گاه رسمی", "شبکهٔ اجتماعی"],
    contact: "آقای رفیعی",
    role: "مدیر فروش",
    phone: "۰۲۱-۸۸۹۴۵۳۱۳",
    site: "mediasound.shop",
    founded: "۱۳۹۵",
    employees: "کمتر از ۱۰ نفر",
    pastBarter: 0,
    verifiedAt: "۲ هفته پیش",
    why: "برندهای گارانتی‌دار موردنظر درخواست را مستقیم عرضه می‌کند؛ به ظرفیت تبلیغاتی تریبون نزدیک است.",
  },
  {
    id: "sup-05",
    name: "صوت‌پرداز آریا",
    field: "واردکنندهٔ تجهیزات صوتی و نوری",
    city: "تهران",
    score: 79,
    crm: "in-crm",
    crmNote: "۱ توافق موفق ۱۴۰۳ — پرداخت سرموعد",
    risk: "medium",
    sources: ["وب‌گاه رسمی", "لیست صنفی"],
    contact: "آقای نادری",
    role: "بازرگانی",
    phone: "۰۲۱-۷۷۸۰۰۹۶۴",
    site: "sotaria.com",
    founded: "۱۳۸۵",
    employees: "۱۰ تا ۲۵ نفر",
    pastBarter: 1,
    verifiedAt: "۲ ماه پیش",
    why: "سابقهٔ تهاتر موفق با تریبون؛ اما تحویل سفارش عمده در توافق قبل ۹ روز تأخیر داشت.",
  },
  {
    id: "sup-06",
    name: "بامداد صوت‌افزار",
    field: "واردات و پخش تجهیزات رویداد",
    city: "تهران",
    score: 73,
    crm: "past-deal",
    crmNote: "توافق ۱۴۰۳ — ارزش ۲۱۰ میلیون تومان",
    risk: "medium",
    sources: ["شبکهٔ اجتماعی", "مراجع CRM"],
    contact: "خانم یوسفی",
    role: "سرپرست فروش",
    phone: "۰۹۱۲-۴۸۵۶۰۳۷",
    site: "bamdadsot.ir",
    founded: "۱۳۹۰",
    employees: "۱۰ تا ۲۵ نفر",
    pastBarter: 1,
    verifiedAt: "۴ ماه پیش",
    why: "توجه اصلی روی تجهیزات رویداد است؛ برای سفارش‌های بالای ۳۰ عدد به زمان ۳ هفته‌ای نیاز دارد.",
  },
  {
    id: "sup-07",
    name: "آوا رایان شرق",
    field: "تأمین‌کنندهٔ تجهیزات صوتی شرق کشور",
    city: "مشهد",
    score: 69,
    crm: "new",
    risk: "medium",
    sources: ["وب‌گاه رسمی", "لیست صنفی"],
    contact: "آقای جلالی",
    role: "مدیرعامل",
    phone: "۰۵۱-۳۸۴۵۰۶۲۱",
    site: "avarayan.ir",
    founded: "۱۳۹۲",
    employees: "۱۰ تا ۲۵ نفر",
    pastBarter: 0,
    verifiedAt: "۵ هفته پیش",
    why: "قیمت رقابتی در شرق کشور؛ ارسال به تهران ۳ تا ۵ روز کاری زمان می‌برد.",
  },
  {
    id: "sup-08",
    name: "آریا استودیو مارکت",
    field: "بازرگانی تجهیزات استودیو",
    city: "تبریز",
    score: 63,
    crm: "new",
    risk: "medium",
    sources: ["شبکهٔ اجتماعی"],
    contact: "آقای طالقانی",
    role: "مالک",
    phone: "۰۹۱۴-۷۱۲۲۹۸۴",
    site: "—",
    founded: "۱۳۹۷",
    employees: "کمتر از ۱۰ نفر",
    pastBarter: 0,
    verifiedAt: "۱ هفته پیش",
    why: "واسطهٔ اصلی نیست؛ برای تنوع‌بخشی به سبد تأمین در حاشیهٔ شمال‌غرب مفید است.",
  },
  {
    id: "sup-09",
    name: "استودیو هامون",
    field: "تجهیز و تجهیزات استودیوهای موسیقی",
    city: "کرج",
    score: 58,
    crm: "new",
    risk: "medium",
    sources: ["وب‌گاه رسمی"],
    contact: "خانم عسگری",
    role: "هماهنگی فروش",
    phone: "۰۲۶-۳۴۲۰۸۷۵٪",
    site: "hamoonstudio.ir",
    founded: "۱۳۹۹",
    employees: "کمتر از ۱۰ نفر",
    pastBarter: 0,
    verifiedAt: "۳ روز پیش",
    why: "فروش پروژه‌ای دارد و تأمین ۴۰ عدد برایش چالش است؛ گزینهٔ احتیاط برای سهمیهٔ ۱۰ عدد.",
  },
  {
    id: "sup-10",
    name: "آرمان صوت‌افزار",
    field: "فروش تجهیزات صوتی خانگی و نیمه‌حرفه‌ای",
    city: "شیراز",
    score: 52,
    crm: "new",
    risk: "high",
    sources: ["لیست صنفی"],
    contact: "آقای کاظمی",
    role: "فروش",
    phone: "۰۷۱-۳۳۳۴۵۸۰۲",
    site: "—",
    founded: "۱۴۰۰",
    employees: "کمتر از ۱۰ نفر",
    pastBarter: 0,
    verifiedAt: "۶ روز پیش",
    why: "تخصص اصلی روی صوتی خانگی است؛ سهمیهٔ استودیویی‌اش محدود و گارانتی رسمی ندارد.",
  },
  {
    id: "sup-11",
    name: "نوراعمار صوت",
    field: "عمده‌فروش لوازم صوتی",
    city: "قزوین",
    score: 47,
    crm: "new",
    risk: "high",
    sources: ["شبکهٔ اجتماعی"],
    contact: "آقای مرادپور",
    role: "مالک",
    phone: "۰۹۱۲-۵۳۳۸۴۷۶",
    site: "—",
    founded: "نامشخص",
    employees: "نامشخص",
    pastBarter: 0,
    verifiedAt: "دیروز",
    why: "مدارک ثبتی ناقص است؛ هم‌اکنون گزینهٔ اصلی به حساب نمی‌آید و در صف نظارت می‌ماند.",
  },
];

/* ─── پایپ‌لاین: لیدها و رویدادها ─── */

export type ActivityKind = "call" | "note" | "move" | "deal" | "lost" | "enrich";

export interface Activity {
  id: string;
  at: string;
  kind: ActivityKind;
  text: string;
}

export interface Lead {
  id: string;
  supplierId?: string;
  company: string;
  field: string;
  contact: string;
  phone: string;
  requestId: string;
  requestTitle: string;
  stage: StageId;
  score: number;
  value?: number;
  commissionPct?: number;
  reason?: string;
  next?: string;
  addedAt: string;
  activities: Activity[];
}

let actSeq = 0;
const act = (at: string, kind: ActivityKind, text: string): Activity => ({
  id: `act-${++actSeq}`,
  at,
  kind,
  text,
});

export const seedLeads: Lead[] = [
  {
    id: "lead-01",
    company: "پارس‌گشت آبی",
    field: "آژانس هواپیمایی و تور داخلی",
    contact: "خانم انصاری",
    phone: "۰۲۱-۸۸۷۶۵۰۳۲",
    requestId: "BR-1405-083",
    requestTitle: "بلیط تور کیش — ۳ شب اقامت",
    stage: "new",
    score: 87,
    addedAt: "امروز",
    activities: [
      act("امروز — ۱۰:۴۵", "enrich", "اعتبارسنجی پلاک ثبتی و سوابق تهاتر تأیید شد."),
      act("امروز — ۱۰:۳۰", "move", "از کشف هوشمند به پایپ‌لاین اضافه شد."),
    ],
  },
  {
    id: "lead-02",
    company: "شیشه‌ساز آریا",
    field: "تولید پارتیشن سکوریت و فریم‌لس",
    contact: "آقای توکلی",
    phone: "۰۲۱-۵۵۱۲۰۹۸۴",
    requestId: "BR-1405-082",
    requestTitle: "پارتیشن اداری شیشه‌ای سکوریت",
    stage: "new",
    score: 81,
    addedAt: "امروز",
    activities: [act("امروز — ۰۹:۱۵", "move", "از کشف هوشمند به پایپ‌لاین اضافه شد.")],
  },
  {
    id: "lead-03",
    company: "کیش‌گشت تابان",
    field: "تورهای گروهی جزیرهٔ کیش",
    contact: "آقای مرادی",
    phone: "۰۹۱۷-۳۵۵۰۲۸۱",
    requestId: "BR-1405-083",
    requestTitle: "بلیط تور کیش — ۳ شب اقامت",
    stage: "scheduled",
    score: 84,
    next: "امروز — ۱۶:۳۰",
    addedAt: "دیروز",
    activities: [
      act("دیروز — ۱۴:۲۵", "note", "برنامهٔ تماس گروهی برای ظرفیت ۳۵۰ نفر-اٌقامت هماهنگ شد."),
    ],
  },
  {
    id: "lead-04",
    company: "شیشه‌پرداز پارسیان",
    field: "نصب و فروش شیشهٔ ساختمانی",
    contact: "آقای شایگان",
    phone: "۰۲۱-۶۶۸۰۱۴۷۷",
    requestId: "BR-1405-082",
    requestTitle: "پارتیشن اداری شیشه‌ای سکوریت",
    stage: "awaiting",
    score: 72,
    addedAt: "دوشنبه",
    activities: [
      act("امروز — ۱۱:۲۰", "call", "اولین تماس انجام شد؛ پروپوزال به‌صورت کتابخانه‌دار ایمیل شد."),
      act("دوشنبه — ۱۶:۰۰", "move", "به «در انتظار پاسخ» منتقل شد؛ پاسخ تا پایان هفته."),
    ],
  },
  {
    id: "lead-05",
    company: "مناطق آزاد سفر",
    field: "تورهای ترکیبی کیش و قشم",
    contact: "خانم صالحی",
    phone: "۰۲۱-۲۲۶۶۰۸۹۱",
    requestId: "BR-1405-083",
    requestTitle: "بلیط تور کیش — ۳ شب اقامت",
    stage: "followup",
    score: 78,
    next: "امروز — ۱۱:۳۰",
    addedAt: "هفتهٔ پیش",
    activities: [
      act("دیروز — ۱۲:۴۰", "call", "قیمت اعلامی جدید ۴٪ بالاتر از بودجه بود؛ درخواست بازنگری."),
      act("سه‌شنبه — ۱۰:۱۰", "note", "سررسید پیگیری امروز تعیین شد — مدیر فروش پاسخ می‌دهد."),
    ],
  },
  {
    id: "lead-06",
    company: "پارتیشن‌ساز پیشگام",
    field: "اجرای پارتیشن اداری مدرن",
    contact: "آقای هاشمی",
    phone: "۰۹۱۲-۶۴۴۱۸۰۳",
    requestId: "BR-1405-082",
    requestTitle: "پارتیشن اداری شیشه‌ای سکوریت",
    stage: "followup",
    score: 68,
    next: "فردا — ۱۰:۰۰",
    addedAt: "دوشنبه",
    activities: [
      act("امروز — ۰۹:۵۵", "call", "بازدید از محل متقاضی اعلام شد؛ صورت‌وضعیت آماده می‌شود."),
    ],
  },
  {
    id: "lead-07",
    company: "سواحل آفتاب کیش",
    field: "اپراتور مستقیم هتل و تور کیش",
    contact: "آقای بذرافشان",
    phone: "۰۷۶-۴۴۲۲۶۳۸۰",
    requestId: "BR-1405-083",
    requestTitle: "بلیط تور کیش — ۳ شب اقامت",
    stage: "negotiation",
    score: 91,
    next: "امروز — ۱۴:۰۰",
    addedAt: "هفتهٔ پیش",
    activities: [
      act("امروز — ۱۰:۰۵", "call", "پیشنهاد نهایی: ۷۰٪ نقد + ۳۰٪ اعتبار تبلیغاتی تریبون؛ سوار بر تصویب مدیرعامل."),
      act("دیروز — ۱۸:۲۰", "note", "ظرفیت زمستانی ۴۰۰ نفر-اٌقامت کتباً رزرو شد."),
    ],
  },
  {
    id: "lead-08",
    company: "راسته‌صدا آریا",
    field: "پخش تجهیزات صوتی حرفه‌ای",
    contact: "آقای نداف",
    phone: "۰۲۱-۷۷۷۸۰۴۴۲",
    requestId: "BR-1405-084",
    requestTitle: "میکروفون کاندنسر استودیویی",
    stage: "negotiation",
    score: 76,
    addedAt: "دیروز",
    activities: [
      act("دیروز — ۱۱:۴۰", "call", "قبول تهاتر با بنر صفحهٔ اول؛ تقسیم تحویل روی ۲ سری ۲۰ عددی."),
    ],
  },
  {
    id: "lead-09",
    company: "چاپ پیشتاز ره‌پویان",
    field: "چاپخانهٔ دیجیتال و افست",
    contact: "خانم فرامرزی",
    phone: "۰۲۱-۵۵۶۶۳۱۴۰",
    requestId: "BR-1405-080",
    requestTitle: "چاپ سررسید و تقویم ۱۴۰۵",
    stage: "won",
    score: 89,
    value: 285_000_000,
    commissionPct: 3,
    addedAt: "۳ هفته پیش",
    activities: [
      act("هفتهٔ پیش", "deal", "توافق ثبت شد: ۲۸۵٬۰۰۰٬۰۰۰ تومان — کمیسیون ۳٪."),
      act(" دوشنبهٔ گذشته", "note", "نمونهٔ چاپ تأیید و تحویل پارت اول زمان‌بندی شد."),
    ],
  },
  {
    id: "lead-10",
    company: "گوشت‌گستران سبلان",
    field: "تولید و پخش گوشت بسته‌بندی‌شده",
    contact: "آقای قهرمانی",
    phone: "۰۴۱-۳۲۲۶۵۸۷۱",
    requestId: "BR-1405-081",
    requestTitle: "گوشت گوساله بسته‌بندی‌شده",
    stage: "won",
    score: 86,
    value: 240_000_000,
    commissionPct: 2,
    addedAt: "۲ هفته پیش",
    activities: [
      act("سه‌شنبهٔ پیش", "deal", "توافق ثبت شد: ۲۴۰٬۰۰۰٬۰۰۰ تومان — کمیسیون ۲٪."),
    ],
  },
  {
    id: "lead-11",
    company: "تورین‌گشت دلفین",
    field: "آژانس مسافرتی",
    contact: "خانم عظیمی",
    phone: "۰۲۱-۸۸۳۶۰۴۵۵",
    requestId: "BR-1405-083",
    requestTitle: "بلیط تور کیش — ۳ شب اقامت",
    stage: "lost",
    score: 55,
    reason: "عدم موجودی در بازهٔ زمانی",
    addedAt: "دوشنبه",
    activities: [
      act("دیروز — ۱۳:۱۵", "lost", "ناموفق اعلام شد — ظرفیت زمستانی تکمیل بود."),
    ],
  },
  {
    id: "lead-12",
    company: "گلس‌نورد ساختمان",
    field: "شیشه‌بری و سکوریت ساختمانی",
    contact: "آقای شفیعی",
    phone: "۰۹۳۵-۷۷۰۱۲۴۸",
    requestId: "BR-1405-082",
    requestTitle: "پارتیشن اداری شیشه‌ای سکوریت",
    stage: "lost",
    score: 49,
    reason: "قیمت خارج از بازهٔ بودجه",
    addedAt: "دوشنبه",
    activities: [
      act("دوشنبه — ۱۷:۴۰", "lost", "ناموفق اعلام شد — قیمت نهایی ۳۸٪ بالاتر از بازهٔ هدف."),
    ],
  },
];

/* ─── داشبورد ─── */

export const dashboardKpis = [
  { key: "req", label: "درخواست‌های فعال", sub: "۴ مورد در حال کشف", value: 8, suffix: "مورد" },
  { key: "calls", label: "تماس این ماه", sub: "میانه ۱۷ تماس در روز کاری", value: 392, suffix: "تماس" },
  { key: "deals", label: "توافق این ماه", sub: "رشد ۲۸٪ نسبت به ماه قبل", value: 9, suffix: "توافق" },
  { key: "value", label: "ارزش تهاتر", sub: "از ابتدای مهر ۱۴۰۵", value: 1.24, suffix: "میلیارد تومان", float: true },
];

export const funnel = [
  { label: "کشف و اعتبارسنجی", count: 148, hex: "#3d6b8c" },
  { label: "تماس گرفته‌شده", count: 64, hex: "#0b3d59" },
  { label: "در مذاکره", count: 18, hex: "#c8193f" },
  { label: "توافق نهایی", count: 9, hex: "#008a76" },
];

export const todayTasks = [
  { time: "۱۱:۳۰", title: "پیگیری قیمت — «مناطق آزاد سفر»", tag: "پیگیری", hex: "#d97706" },
  { time: "۱۴:۰۰", title: "ارائهٔ فهرست کشف میکروفون به مدیر تهاتر", tag: "کشف", hex: "#3d6b8c" },
  { time: "۱۶:۳۰", title: "تماس برنامه‌ریزی‌شده — «کیش‌گشت تابان»", tag: "تماس", hex: "#0b3d59" },
  { time: "۱۷:۱۵", title: "ثبت صورت‌جلسهٔ مذاکرهٔ «سواحل آفتاب کیش»", tag: "مذاکره", hex: "#c8193f" },
];

export const LOSS_REASONS = [
  "قیمت خارج از بازهٔ بودجه",
  "عدم موجودی در بازهٔ زمانی",
  "پاسخ‌گو نبود / پیگیری نشد",
  "ترجیح تأمین‌کنندهٔ رقیب",
  "عدم پذیرش تهاتر تبلیغاتی",
];

export const QUICK_LOGS = [
  { label: "پاسخ مثبت — قول پیگیری", kind: "call" as ActivityKind },
  { label: "بی‌پاسخ — دوباره تماس بگیر", kind: "call" as ActivityKind },
  { label: "درخواست پیش‌فاکتور/مدارک", kind: "note" as ActivityKind },
  { label: "صورت‌جلسهٔ مذاکره", kind: "note" as ActivityKind },
];
