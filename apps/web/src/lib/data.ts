import type { StageId } from "@triboon/shared";
import { SAMPLE_COMPANIES, SAMPLE_DEALS, SAMPLE_REQUESTS, SAMPLE_TITLE_SUGGESTIONS } from "./sample-data";

/* قالب‌بندی، تاریخ و مراحل پایپ‌لاین در @triboon/shared هستند؛ برای سازگاری از این‌جا هم صادر می‌شوند. */
export {
  faNum, toEnDigits, fmtMoney, fmtToman, fmtShort, fmtInput,
  fmtDate, fmtDateFull, fmtTime, relDay, followUpTone,
  STAGES, stageById, type StageId,
} from "@triboon/shared";

/* ---------- تایپ‌ها ---------- */
export type CatId =
  | "audio" | "travel" | "food" | "office"
  | "home" | "it" | "print" | "building";

export type ViewId = "dashboard" | "calls" | "suppliers" | "deals" | "request" | "discovery" | "pipeline" | "reports" | "settings";

export interface Category { id: CatId; label: string }

export interface Company {
  id: string;
  name: string;
  cat: CatId;
  city: string;
  goods: string;
  phone: string;
  site?: string;
  insta?: string;
  phoneVerified: boolean;
  crm: "customer" | "old_lead" | "none";
  crmNote?: string;
  estValue: number;
  reach: number;
}

export interface BarterRequest {
  id: string;
  code: string;
  title: string;
  cat: CatId;
  qty: string;
  neededValue: number;
  offeredValue: number;
  deadlineDays: number;
  priority: "normal" | "urgent";
  crmMatch: boolean;
  note?: string;
  createdAt: Date;
}

export interface Activity {
  id: string;
  type: "call" | "note" | "stage" | "win" | "lose" | "followup";
  text: string;
  date: Date;
  by: string;
}

export interface Deal {
  id: string;
  companyId: string;
  requestId: string;
  stage: StageId;
  value: number;
  score: number;
  owner: string;
  callCount: number;
  nextFollowUp: Date | null;
  activities: Activity[];
  createdAt: Date;
  winInfo?: { value: number; commissionPct: number; note?: string };
  loseInfo?: { reason: string; note?: string };
}

export interface Owner { id: string; name: string; role: string; color: string; me?: boolean }

/* ---------- ثابت‌ها ---------- */
export const CATEGORIES: Category[] = [
  { id: "audio", label: "صوتی و تصویری" },
  { id: "travel", label: "سفر و تور" },
  { id: "food", label: "مواد غذایی" },
  { id: "office", label: "اداری و مبلمان" },
  { id: "home", label: "خانه و آشپزخانه" },
  { id: "it", label: "دیجیتال و اکانت" },
  { id: "print", label: "کیف، چاپ و بسته‌بندی" },
  { id: "building", label: "ساختمان و تأسیسات" },
];

/** کارشناسان واقعی تیم (داده‌های نمونه تا اتصال پایپ‌لاین به API). کاربر جاری در store اضافه می‌شود. */
export const MOCK_OWNERS: Owner[] = [
  { id: "hadi", name: "هادی", role: "کارشناس تهاتر", color: "var(--color-vio)" },
  { id: "ilya", name: "ایلیا", role: "کارشناس تهاتر", color: "var(--color-gold-deep)" },
  { id: "kousha", name: "کوشا", role: "مدیر تهاتر", color: "var(--color-growth)" },
];

/** دلایل شکست، از یادداشت‌های واقعی لاگ تماس. */
export const LOST_REASONS = [
  "عدم تمایل به تهاتر",
  "فقط نقدی کار می‌کنند",
  "نیازی به تبلیغات ندارند",
  "آمادگی مالی ندارند",
  "موجود نبودن کالا",
  "پروژهٔ طرف مقابل لغو شد",
  "عدم پاسخ پس از پیگیری مکرر",
  "سایر",
];

export const CALL_OUTCOMES = [
  { id: "noanswer", label: "پاسخگو نبودند" },
  { id: "talked", label: "صحبت شد — پیگیری" },
  { id: "sent", label: "لیست/آفر ارسال شد" },
  { id: "interested", label: "علاقه‌مند — مرحله بعد" },
  { id: "off", label: "خاموش / در دسترس نیست" },
  { id: "refused", label: "عدم تمایل" },
];

export const DISCOVERY_SOURCES = [
  "لاگ تماس و سوابق تهاتر",
  "ترب و ایمالز",
  "جست‌وجوی وب",
  "پارتنرهای یکتانت",
];

/** پرتکرارترین محصولات لاگ تماس */
export const TITLE_SUGGESTIONS = SAMPLE_TITLE_SUGGESTIONS;

/* ---------- داده‌های نمونه: از اکسل‌های واقعی (scripts/gen_sample_data.py) ---------- */
export const COMPANIES: Company[] = SAMPLE_COMPANIES;
export const companyById = (id: string) => COMPANIES.find((c) => c.id === id)!;

export const SEED_REQUESTS: BarterRequest[] = SAMPLE_REQUESTS;

export const uid = () => Math.random().toString(36).slice(2, 10);

/** هش قطعی برای نمرات پایدار */
const seeded = (key: string) => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
};

const RELATED: Record<CatId, CatId[]> = {
  audio: ["it"],
  travel: ["food"],
  food: ["home"],
  office: ["building", "home"],
  home: ["food", "office"],
  it: ["audio"],
  print: ["office"],
  building: ["office", "home"],
};

export function scoreBreakdown(reqId: string, c: Company, reqCat: CatId) {
  const match =
    c.cat === reqCat ? 30 + Math.round(seeded(c.id + reqId) * 10)
    : RELATED[c.cat]?.includes(reqCat) ? 18 + Math.round(seeded(c.id + reqId) * 8)
    : 8 + Math.round(seeded(c.id + reqId) * 6);
  const validation = (c.phoneVerified ? 10 : 3) + (c.site ? 10 : 4) + (c.insta ? 8 : 3);
  const crm = c.crm === "customer" ? 20 : c.crm === "old_lead" ? 12 : 5;
  const reach = c.reach;
  const jitter = Math.round((seeded(reqId + c.id + "j") - 0.5) * 6);
  const total = Math.max(4, Math.min(98, match + validation + crm + reach + jitter));
  return {
    total,
    parts: [
      { label: "تطابق کالا/خدمت", v: Math.min(40, match), max: 40, color: "var(--color-mint)" },
      { label: "اعتبار منابع", v: Math.min(30, validation), max: 30, color: "var(--color-vio)" },
      { label: "سابقه CRM", v: crm, max: 20, color: "var(--color-growth)" },
      { label: "دسترس‌پذیری", v: reach, max: 10, color: "var(--color-sky-soft)" },
    ],
  };
}

export function getMatches(req: BarterRequest): { company: Company; score: number }[] {
  const scored = COMPANIES.map((company) => ({
    company,
    score: scoreBreakdown(req.id, company, req.cat).total,
  }));
  const direct = scored.filter((s) => s.company.cat === req.cat);
  const related = scored
    .filter((s) => s.company.cat !== req.cat && RELATED[s.company.cat]?.includes(req.cat))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  return [...direct, ...related].sort((a, b) => b.score - a.score);
}

/* ---------- سید پایپ‌لاین ---------- */
export const SEED_DEALS: Deal[] = SAMPLE_DEALS.map((d) => {
  const req = SEED_REQUESTS.find((r) => r.id === d.requestId)!;
  return { ...d, score: scoreBreakdown(req.id, companyById(d.companyId), req.cat).total };
});
