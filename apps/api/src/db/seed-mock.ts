/**
 * دادهٔ نمونهٔ باکیفیت برای توسعه و تست دستی؛ همهٔ وضعیت‌ها را پوشش می‌دهد:
 * نیازها (همهٔ وضعیت‌ها و هدف‌ها)، سرنخ‌ها (هر هفت مرحله، پیگیری گذشته/امروز/آینده)، تماس‌ها (همهٔ نتیجه‌ها)، پیام و یادداشت،
 * توافق‌ها (همهٔ انواع ردیف)، اعتبار، حساب‌ها (تعهد و پرداخت و اختلاف)، کمیسیون و تسویه (همهٔ مرحله‌ها)، کشف و پروفایل شرکت.
 *
 * اجرا:  pnpm db:seed-mock
 * فقط روی دیتابیس لوکال کار می‌کند و دادهٔ کسب‌وکار قبلی (تأمین‌کننده، نیاز، سرنخ، توافق، تسویه…) را پاک می‌کند؛
 * کاربران، سازمان‌ها، کاتالوگ محصول، قواعد کمیسیون، لیست‌های تهاتر و پروفایل‌های امتیازدهی می‌مانند.
 * تاریخ‌ها نسبت به «امروز» ساخته می‌شوند تا داده همیشه تازه بماند.
 */
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { squashKey, periodOfIso, LOST_REASONS, type StageId } from "@triboon/shared";
import { requireEnv } from "../env";
import { createApp } from "../app";
import { hashPassword } from "../lib/password";
import { createDb } from "./client";
import { seed } from "./seed";
import {
  barterRequests, callLogs, categories, companyProfiles, contacts, discoveryCandidates, discoveryJobs, leadEvents, leadNotes, leads,
  organizations, products, supplierProducts, suppliers, users,
} from "./schema";

const url = requireEnv("DATABASE_URL");
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url) || process.env.NODE_ENV === "production") {
  throw new Error("seed-mock فقط روی دیتابیس لوکال اجرا می‌شود");
}

/* ---------- ابزارهای کوچک ---------- */
let state = 1405;
const rnd = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const chance = (p: number) => rnd() < p;
const now = Date.now();
const ago = (days: number, hour = 10, minute = 0) => { const d = new Date(now - days * 86400_000); d.setHours(hour, minute, 0, 0); return d; };
const inDays = (days: number, hour = 10) => ago(-days, hour);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const PASS = "Mock-Pass-1234";

/* ---------- داده‌های ثابت ---------- */
const MOCK_USERS = [
  { username: "mockadmin", name: "مدیر آزمایشی", role: "admin" as const, org: "triboon" },
  { username: "mgr", name: "مدیر تهاتر", role: "manager" as const, org: "triboon", password: "admin" },
  { username: "finance1", name: "نگین مالی", role: "finance" as const, org: "triboon" },
  { username: "hadi", name: "هادی", role: "specialist" as const, org: "triboon", password: "admin" },
  { username: "sara", name: "سارا احمدی", role: "specialist" as const, org: "triboon" },
  { username: "reza", name: "رضا کریمی", role: "specialist" as const, org: "triboon" },
  { username: "avisheh1", name: "مریم آویشه", role: "org_member" as const, org: "avisheh" },
  { username: "imaj1", name: "پویا ایماژ", role: "org_member" as const, org: "imaj" },
  { username: "yektanet1", name: "نازنین یکتانت", role: "org_member" as const, org: "yektanet" },
];

type Sup = { name: string; domain: string | null; city: string | null; products: string[]; notes?: string; source?: "manual" | "import" | "ai" | "partners"; partner?: boolean; dnc?: boolean; contacts: { name: string | null; role?: string; phone: string | null; raw?: string; channel?: "tel" | "whatsapp" | "meet" }[]; profile?: "done" | "pending" | "failed" };
const SUPPLIERS: Sup[] = [
  { name: "فروشگاه گرمایش پارس", domain: "garmayesh-pars.ir", city: "تهران", products: ["شیرآلات"], notes: "نمایندگی رسمی چند برند هیتر و بخاری", contacts: [{ name: "آقای صدری", role: "مدیر فروش", phone: "09121234501" }, { name: "خانم نوری", role: "حسابداری", phone: "02144556601" }], profile: "done" },
  { name: "ماربل‌سرا", domain: "marbelsara.com", city: "اصفهان", products: ["ماربل شیت و کفپوش"], contacts: [{ name: "مهندس فرهادی", role: "مدیر عامل", phone: "09131112233", channel: "whatsapp" }], profile: "done", partner: true },
  { name: "کیف و کوله آرتا", domain: "artabag.ir", city: "تبریز", products: ["کیف و کوله"], contacts: [{ name: "آرتا محمدی", phone: "09141234567" }, { name: null, phone: "09351234000" }] },
  { name: "تور و سفر آسمان", domain: "asemantour.com", city: "تهران", products: ["تور و هتل"], notes: "فقط به‌صورت تهاتر رپورتاژ کار می‌کنند", contacts: [{ name: "خانم رحیمی", role: "مدیر بازرگانی", phone: "09122001122" }], profile: "done" },
  { name: "اسپرسوی تازه", domain: "freshespresso.ir", city: "تهران", products: ["قهوه"], contacts: [{ name: "بهزاد", phone: "09124445566", channel: "whatsapp" }], partner: true },
  { name: "گوشت ممتاز رضوی", domain: "goosht-razavi.ir", city: "مشهد", products: ["گوشت"], contacts: [{ name: "حاج آقا رضوی", phone: "09151234321" }, { name: "پسر ایشان", phone: "09151239999" }] },
  { name: "کارگاه چرم ایران", domain: "iranleather.ir", city: "تبریز", products: ["چرم طلا"], contacts: [{ name: "آقای شریفی", phone: "09143332211" }], profile: "pending" },
  { name: "پکیج هدیه رویا", domain: "royagift.com", city: "شیراز", products: ["پک هدیه", "خوراکی سالم"], contacts: [{ name: "رویا", role: "مؤسس", phone: "09171112244", channel: "whatsapp" }] },
  { name: "لوازم کامپیوتر نوین", domain: "novinpc.ir", city: "تهران", products: ["لوازم کامپیوتری", "کارت گرافیک"], contacts: [{ name: "مهندس حیدری", phone: "09122223344" }, { name: "پشتیبانی", phone: "02188990011" }], profile: "done" },
  { name: "سرفیس‌پلاس", domain: "surfaceplus.ir", city: "تهران", products: ["لپ تاپ سرفیس"], contacts: [{ name: "علی", phone: "09120001122" }], source: "ai" },
  { name: "چاپ‌خانه سپید", domain: "sepidprint.ir", city: "اصفهان", products: ["موارد چاپی"], contacts: [{ name: "خانم سپید", phone: "09133334455" }] },
  { name: "شبکه‌گستر آرین", domain: "arian-net.com", city: "کرج", products: ["تجهیزات شبکه"], contacts: [{ name: "آرین", phone: "09123335577" }], profile: "failed" },
  { name: "ماساژور سلامت", domain: "salamatmassage.ir", city: "تهران", products: ["ماساژ"], contacts: [{ name: "دکتر نیکزاد", role: "مدیر", phone: "09126667788" }] },
  { name: "ظروف بهار", domain: "baharzoroof.ir", city: "قم", products: ["ظروف پلاستیکی"], contacts: [{ name: "آقای بهار", phone: "09125553311" }] },
  { name: "سوسیس و کالباس پگاه‌نو", domain: "pegahnow.ir", city: "تهران", products: ["سوسیس کالباس"], contacts: [{ name: "خانم پگاه", phone: "09127771100" }], partner: true },
  { name: "اکانت‌شاپ ایرانیان", domain: "accountshop.ir", city: "تهران", products: ["اکانت هوش مصنوعی"], notes: "فروش اکانت و گیفت‌کارت", contacts: [{ name: "پشتیبانی تلگرام", phone: "09128889900", channel: "whatsapp" }], source: "ai" },
  { name: "کارت هدیه رضایت", domain: "rezayatgift.ir", city: "تهران", products: ["کارت هدیه اعتباری"], contacts: [{ name: "امیرحسین", phone: "09123456780" }] },
  { name: "موبایل‌سنتر کیان", domain: "kianmobile.ir", city: "شیراز", products: ["موبایل"], contacts: [{ name: "کیان", phone: "09177771234" }, { name: null, phone: null, raw: "داخلی ۲۲۳ - واتساپ" }] },
  { name: "درمانگاه زیبایی مهر", domain: "mehrbeauty.ir", city: "تهران", products: ["ماساژ"], dnc: true, notes: "درخواست کرده‌اند تماس نگیریم", contacts: [{ name: "منشی", phone: "02122334455" }] },
  { name: "مبلمان اداری آراد", domain: "aradoffice.ir", city: "کرج", products: ["خرده لوازم"], contacts: [{ name: "آقای آراد", phone: "09124443300" }] },
  { name: "هتل‌بوک ایران", domain: "hotelbook.ir", city: "تهران", products: ["تور و هتل"], contacts: [{ name: "نیلوفر", phone: "09361112299" }], profile: "done" },
  { name: "خشکبار سلامت", domain: "khoshkbar-salamat.ir", city: "یزد", products: ["خوراکی سالم"], contacts: [{ name: "حسین‌زاده", phone: "09131118800" }] },
  { name: "تجهیزات صنعتی فولاد", domain: "fouladtech.ir", city: "اراک", products: ["شیرآلات و تجهیزات ساختمانی"], contacts: [{ name: "مهندس فولادی", phone: "09181112200" }] },
  { name: "بدون‌سایت — فروشگاه محلی گل", domain: null, city: "رشت", products: ["خرده لوازم"], contacts: [{ name: "خانم گلی", phone: "09111234888" }], source: "manual" },
  { name: "ساعت و زیورآلات زرین", domain: "zarrinwatch.ir", city: "تهران", products: ["چرم طلا"], contacts: [{ name: "زرین", phone: "09120004455" }], source: "import" },
  { name: "کافه‌رستوران بنفشه", domain: "banafshe-cafe.ir", city: "تهران", products: ["قهوه"], contacts: [{ name: "بنفشه", phone: "09126543210" }] },
  { name: "پرینت‌پلاس", domain: "printplus.ir", city: "تهران", products: ["پرینتر"], contacts: [{ name: "سهیل", phone: "09122100200" }] },
  { name: "لوازم خانگی ستاره", domain: "setareh-appliance.ir", city: "ساری", products: ["خرده لوازم"], contacts: [{ name: "آقای ستاره", phone: "09111113300" }] },
  { name: "ملزومات بسته‌بندی ایران‌پک", domain: "iranpack.ir", city: "تهران", products: ["ظروف پلاستیکی"], contacts: [{ name: "ایران‌پک", phone: "02177665544" }] },
  { name: "خدمات حقوقی عدالت", domain: "edalat-law.ir", city: "تهران", products: ["وکیل"], contacts: [{ name: "دکتر عدالت", role: "وکیل پایه یک", phone: "09128001122" }], partner: true },
];

type Req = { title: string; org: string; purpose: "internal_need" | "revenue" | "personal" | "unknown"; product: string | null; quantity?: string; value: number | null; status: "open" | "in_progress" | "done" | "cancelled"; assignee: string | null; desc?: string; links?: { url: string; title: string | null }[]; queries?: string[]; daysAgo: number; creator: string };
const REQUESTS: Req[] = [
  { title: "هیتر تابشی برقی (مناسب فضای باز کافه و رستوران)", org: "yektanet", purpose: "internal_need", product: "شیرآلات", quantity: "۸ دستگاه", value: 120_000_000, status: "in_progress", assignee: "hadi", desc: "برای فضای باز طبقه‌ی همکف؛ ترجیحاً تابشی با کنترل از راه دور و گارانتی.", links: [{ url: "https://example.ir/heater", title: "نمونه‌ی موردنظر" }], queries: ["هیتر تابشی برقی فضای باز", "بخاری برقی کافه"], daysAgo: 24, creator: "avisheh1" },
  { title: "ماربل شیت و کفپوش برای دفتر جدید", org: "imaj", purpose: "internal_need", product: "ماربل شیت و کفپوش", quantity: "۲۰۰ متر مربع", value: 480_000_000, status: "in_progress", assignee: "sara", desc: "طرح‌های روشن؛ نصب هم انجام شود.", queries: ["ماربل شیت", "کفپوش ماربل"], daysAgo: 40, creator: "imaj1" },
  { title: "اکانت هوش مصنوعی برای تیم محتوا", org: "yektanet", purpose: "internal_need", product: "اکانت هوش مصنوعی", quantity: "۱۰ اکانت یک‌ساله", value: 95_000_000, status: "in_progress", assignee: "reza", queries: ["خرید اکانت هوش مصنوعی"], daysAgo: 17, creator: "yektanet1" },
  { title: "کیف و کوله‌ی تبلیغاتی همایش", org: "avisheh", purpose: "revenue", product: "کیف و کوله", quantity: "۵۰۰ عدد", value: 150_000_000, status: "open", assignee: null, desc: "با لوگوی چاپی دو رنگ. تحویل تا آخر ماه.", daysAgo: 3, creator: "avisheh1" },
  { title: "تور خارجی ویژه‌ی تیم فروش", org: "triboon", purpose: "personal", product: "تور و هتل", value: 60_000_000, status: "open", assignee: "hadi", daysAgo: 6, creator: "hadi" },
  { title: "قهوه‌ی اسپرسو برای دفتر", org: "triboon", purpose: "internal_need", product: "قهوه", quantity: "۳۰ کیلو", value: 18_000_000, status: "done", assignee: "sara", daysAgo: 55, creator: "sara" },
  { title: "صندلی ارگونومیک اداری", org: "imaj", purpose: "internal_need", product: "خرده لوازم", quantity: "۲۴ عدد", value: 210_000_000, status: "in_progress", assignee: "reza", daysAgo: 31, creator: "imaj1" },
  { title: "پکیج هدیه‌ی نوروزی مشتریان", org: "avisheh", purpose: "revenue", product: "پک هدیه", quantity: "۳۰۰ پک", value: 270_000_000, status: "open", assignee: null, daysAgo: 1, creator: "avisheh1" },
  { title: "لپ‌تاپ سرفیس برای طراحان", org: "yektanet", purpose: "internal_need", product: "لپ تاپ سرفیس", quantity: "۴ عدد", value: 320_000_000, status: "in_progress", assignee: "hadi", daysAgo: 12, creator: "yektanet1" },
  { title: "خدمات حقوقی قراردادهای همکاری", org: "triboon", purpose: "internal_need", product: "وکیل", value: 80_000_000, status: "done", assignee: "sara", daysAgo: 70, creator: "mgr" },
  { title: "ماساژور برای فضای استراحت کارکنان", org: "avisheh", purpose: "internal_need", product: "ماساژ", quantity: "۶ دستگاه", value: 75_000_000, status: "cancelled", assignee: "reza", desc: "به‌دلیل تغییر بودجه لغو شد.", daysAgo: 45, creator: "avisheh1" },
  { title: "چاپ بروشور و کاتالوگ", org: "imaj", purpose: "revenue", product: "موارد چاپی", quantity: "۲۰۰۰ برگ", value: 36_000_000, status: "in_progress", assignee: "sara", daysAgo: 9, creator: "imaj1" },
  { title: "تجهیزات شبکه برای انبار", org: "triboon", purpose: "unknown", product: "تجهیزات شبکه", value: null, status: "open", assignee: null, daysAgo: 0, creator: "mgr" },
  { title: "گوشت و مواد پروتئینی برای رستوران", org: "kousha", purpose: "personal", product: "گوشت", quantity: "۲۰۰ کیلو", value: 54_000_000, status: "in_progress", assignee: "hadi", daysAgo: 21, creator: "mgr" },
];

/* برای هر نیاز: چند سرنخ در هر مرحله (به ترتیب تأمین‌کننده‌های مناسب) */
const STAGE_PLAN: Record<number, Partial<Record<StageId, number>>> = {
  0: { new: 2, queued: 1, contacted: 3, negotiating: 2, draft: 1, won: 1, lost: 2 },
  1: { new: 1, queued: 2, contacted: 2, negotiating: 2, draft: 1, won: 2, lost: 1 },
  2: { new: 2, contacted: 2, negotiating: 1, won: 1, lost: 1 },
  3: { new: 1 },
  4: { queued: 1, contacted: 1 },
  5: { won: 2, lost: 2 },
  6: { queued: 1, contacted: 2, negotiating: 1, draft: 1, lost: 1 },
  7: {},
  8: { new: 1, contacted: 2, negotiating: 1, won: 1 },
  9: { won: 1, lost: 1 },
  10: { contacted: 1, lost: 2 },
  11: { new: 2, queued: 1, contacted: 1, negotiating: 1 },
  12: {},
  13: { new: 1, contacted: 1, negotiating: 1, draft: 1 },
};

const STAGE_ORDER: StageId[] = ["queued", "contacted", "negotiating", "meeting", "draft", "won", "lost"];
const CALL_NOTES: Record<string, string[]> = {
  no_answer: ["تلفن پاسخ نداد، بعداً دوباره تماس بگیرم.", "دو بار زنگ زدم برنداشتند.", "پیام صوتی گذاشتم."],
  unreachable: ["تلفن خاموش بود.", "خارج از دسترس."],
  talked: ["با مسئول فروش صحبت شد؛ گفتند لیست قیمت را بفرستیم.", "توضیح دادیم تهاتر چطور کار می‌کند، فکر می‌کنند.", "مدیر درگیر بود، قرار شد فردا زنگ بزنند."],
  sent_offer: ["لیست رپورتاژ و تعرفه‌ها در واتساپ ارسال شد.", "پیشنهاد تهاتر ۵۰٪ ارسال شد."],
  interested: ["علاقه‌مند به تهاتر با رپورتاژ؛ جزئیات قیمت را می‌خواهند.", "گفتند تا هفته‌ی آینده تصمیم می‌گیرند."],
  refused: ["تمایلی به تهاتر ندارند.", "گفتند فقط نقدی."],
  no_need: ["الان نیازی به تبلیغات ندارند.", "تبلیغاتشان را از جای دیگری تأمین می‌کنند."],
  unknown: ["نتیجه مشخص نشد."],
};
const MESSAGES = [
  { channel: "whatsapp", direction: "out", body: "سلام وقت بخیر، از تریبون پیام می‌دهم؛ پیشنهاد تهاتر را برایتان فرستادم." },
  { channel: "whatsapp", direction: "in", body: "سلام، ممنون. لیست را دیدم، می‌شود قیمت‌ها را کمی تغییر دهید؟" },
  { channel: "telegram", direction: "out", body: "لینک نمونه‌ی رپورتاژ را ارسال کردم، لطفاً بررسی بفرمایید." },
  { channel: "sms", direction: "out", body: "تریبون: پیشنهاد تهاتر شما آماده است. برای هماهنگی تماس بگیرید." },
  { channel: "email", direction: "in", body: "پیشنهاد را به مدیرعامل ارجاع دادیم؛ تا آخر هفته پاسخ می‌دهیم." },
];

async function main() {
  const { db, close } = createDb(url);
  const secretKey = randomBytes(32);
  const app = createApp({ db, secretKey, secureCookies: false });
  const call = async (cookie: string, path: string, method: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), cookie }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (res.status >= 400) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  const login = async (username: string, password: string) => {
    const res = await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
    if (res.status !== 200) throw new Error(`login ${username} → ${res.status}`);
    return res.headers.get("set-cookie")!.split(";")[0];
  };

  /* ---------- ۱) پاک‌سازی دادهٔ کسب‌وکار ---------- */
  console.log("پاک‌سازی دادهٔ قبلی…");
  await db.execute(sql`truncate table
    account_attachments, account_comments, account_entries, account_facilities, account_share_links,
    ai_usage, call_logs, commission_entries, credit_ledger, deal_lines, deals, discovery_candidates, discovery_jobs,
    lead_events, lead_notes, leads, request_attachments, settlement_events, settlement_lines, settlements,
    supplier_products, contacts, company_profiles, suppliers, barter_requests, audit_log
    restart identity cascade`);
  await db.execute(sql`delete from pay_schemes`);
  await seed(db, { username: "admin", password: "unused-existing-admin", name: "مدیر سیستم" });

  /* ---------- ۲) کاربران ---------- */
  const orgRows = await db.select().from(organizations);
  const orgId = (code: string) => orgRows.find((o) => o.code === code)!.id;
  const uid: Record<string, string> = {};
  for (const u of MOCK_USERS) {
    const hash = await hashPassword(u.password ?? PASS);
    const [ex] = await db.select({ id: users.id }).from(users).where(eq(users.username, u.username));
    if (ex) { await db.update(users).set({ name: u.name, role: u.role, organizationId: orgId(u.org), passwordHash: hash, isActive: true }).where(eq(users.id, ex.id)); uid[u.username] = ex.id; }
    else { const [r] = await db.insert(users).values({ username: u.username, name: u.name, role: u.role, organizationId: orgId(u.org), passwordHash: hash }).returning({ id: users.id }); uid[u.username] = r.id; }
  }
  const [{ id: kousha }] = await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")).limit(1);
  uid.admin = kousha;

  /* ---------- ۳) طرح پرداخت کارشناس‌ها (پیش از هر تسویهٔ بسته) ---------- */
  const [adminCookie, mgrCookie, finCookie] = await Promise.all([login("mockadmin", PASS), login("mgr", "admin"), login("finance1", PASS)]);
  const schemes: Record<string, unknown> = {
    hadi: { mode: "salary_commission", salary: 120_000_000, baseKinds: ["list_media", "yektanet_panel"], floor: 300_000_000, belowFloor: "warn", tierMethod: "total", draw: "none", tiers: [{ from: 300_000_000, ratePct: "2" }, { from: 600_000_000, ratePct: "3.5" }] },
    sara: { mode: "commission", salary: 0, baseKinds: ["list_media"], floor: 0, belowFloor: "none", tierMethod: "total", draw: "none", tiers: [] },
    reza: { mode: "salary", salary: 90_000_000, baseKinds: ["list_media"], floor: 200_000_000, belowFloor: "prorate", tierMethod: "marginal", draw: "recoverable", tiers: [{ from: 200_000_000, ratePct: "1.5" }, { from: 500_000_000, ratePct: "3" }] },
  };
  for (const [name, config] of Object.entries(schemes)) await call(adminCookie, `/commissions/schemes/${uid[name]}`, "PUT", { effectiveFrom: "2026-05-01", config });

  /* ---------- ۴) تأمین‌کننده‌ها، مخاطب‌ها، محصول‌ها ---------- */
  console.log("تأمین‌کننده‌ها…");
  const prodRows = await db.select().from(products);
  const prodId = (name: string | null) => (name ? prodRows.find((p) => p.name === name)?.id ?? null : null);
  const catRows = await db.select().from(categories);
  const supId: string[] = [];
  const contactIds: string[][] = [];
  for (const s of SUPPLIERS) {
    const [row] = await db.insert(suppliers).values({
      name: s.name, nameKey: squashKey(s.name), domain: s.domain, city: s.city, source: s.source ?? (s.partner ? "partners" : "manual"), notes: s.notes ?? null, doNotContact: !!s.dnc,
      yektanetAdvertiserId: s.partner ? String(int(10000, 99999)) : null,
      partnerInfo: s.partner ? { category: pick(catRows).name, totalToman: int(80, 900) * 1_000_000, netToman: int(40, 500) * 1_000_000, firstCooperation: "۱۴۰۳/۰۴", lastCooperation: "۱۴۰۵/۰۶", requesters: pick(["آویشه", "ایماژ", "یکتانت", "آویشه، ایماژ"]) } : null,
      createdAt: ago(int(30, 120)),
    }).returning({ id: suppliers.id });
    supId.push(row.id);
    const ids: string[] = [];
    for (const c of s.contacts) {
      const [r] = await db.insert(contacts).values({ supplierId: row.id, name: c.name, role: c.role ?? null, phone: c.phone, phoneRaw: c.raw ?? null, channel: c.channel ?? "tel" }).returning({ id: contacts.id });
      ids.push(r.id);
    }
    contactIds.push(ids);
    for (const pn of s.products) { const p = prodId(pn); if (p) await db.insert(supplierProducts).values({ supplierId: row.id, productId: p }).onConflictDoNothing(); }
    if (s.profile && s.domain) {
      await db.insert(companyProfiles).values(s.profile === "done"
        ? { domain: s.domain, status: "done", name: s.name, summary: `${s.name} از فعالان حوزه‌ی ${s.products[0]} است و بیش از ده سال سابقه دارد.`, activity: s.products.join("، "), foundedYear: int(1385, 1400), phones: s.contacts.map((c) => c.phone).filter(Boolean) as string[], emails: [`info@${s.domain}`], socials: [{ platform: "instagram", url: `https://instagram.com/${s.domain.split(".")[0]}` }], addresses: [{ label: "دفتر مرکزی", text: `${s.city}، خیابان اصلی، پلاک ${int(1, 200)}` }], sources: [`https://${s.domain}`, `https://${s.domain}/about`] }
        : s.profile === "failed" ? { domain: s.domain, status: "failed", error: "سایت در دسترس نبود (timeout)" }
        : { domain: s.domain, status: "pending" });
    }
  }

  /* ---------- ۵) نیازها ---------- */
  console.log("نیازها و سرنخ‌ها…");
  const reqId: number[] = [];
  for (const [i, r] of REQUESTS.entries()) {
    const catId = prodRows.find((p) => p.id === prodId(r.product))?.categoryId ?? null;
    const [row] = await db.insert(barterRequests).values({
      code: `BTR-${1001 + i}`, organizationId: orgId(r.org), purpose: r.purpose, title: r.title, productId: prodId(r.product), categoryId: catId, quantity: r.quantity ?? null,
      estimatedValue: r.value, description: r.desc ?? null, links: r.links ?? [], searchQueries: r.queries ?? [], source: "manual", status: r.status,
      assigneeId: r.assignee ? uid[r.assignee] : null, assignedBy: r.assignee ? uid.mgr : null, assignedAt: r.assignee ? ago(r.daysAgo - 0.5) : null,
      createdBy: uid[r.creator], createdAt: ago(r.daysAgo),
    }).returning({ id: barterRequests.id });
    reqId.push(row.id);
  }

  /* ---------- ۶) سرنخ‌ها، تماس‌ها، پیام‌ها، رویدادها ---------- */
  const OWNERS = ["hadi", "sara", "reza"];
  let supCursor = 0;
  const leadList: { id: string; reqIdx: number; supIdx: number; stage: StageId; owner: string }[] = [];
  let importRow = 1;
  for (const [ri, plan] of Object.entries(STAGE_PLAN)) {
    const reqIdx = Number(ri);
    const req = REQUESTS[reqIdx];
    const used = new Set<number>();
    for (const stage of STAGE_ORDER) {
      // مرحلهٔ قدیمی «جدید» در طرح‌ها به «در صف تماس» می‌پیوندد
      for (let k = 0; k < (plan[stage] ?? 0) + (stage === "queued" ? (plan.new ?? 0) : 0); k++) {
        let si = supCursor++ % SUPPLIERS.length;
        while (used.has(si)) si = supCursor++ % SUPPLIERS.length;
        used.add(si);
        const owner = req.assignee && chance(0.75) ? req.assignee : pick(OWNERS);
        const startAgo = int(Math.min(4, req.daysAgo), Math.max(5, req.daysAgo));
        const createdAt = ago(startAgo, int(9, 17));
        // مسیر مرحله‌ها تا مرحلهٔ هدف؛ «won» با ثبت توافق (API) انجام می‌شود، پس این‌جا تا draft می‌رود
        const target = stage === "won" ? "draft" : stage;
        const path = target === "lost" ? (["queued", "contacted", chance(0.5) ? "negotiating" : "contacted", "lost"] as StageId[]).filter((v, idx, a) => idx === 0 || v !== a[idx - 1]) : STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(target) + 1);
        const followUp =
          ["won", "lost"].includes(stage) ? null :
          stage === "queued" ? null :
          pick([ago(2, 11), ago(1, 15), ago(0, 9), ago(0, 16), inDays(0, 18), inDays(1, 10), inDays(3, 11), inDays(7, 10), null]);
        const lose = stage === "lost" ? pick(LOST_REASONS) : null;
        const [lead] = await db.insert(leads).values({
          requestId: reqId[reqIdx], supplierId: supId[si], ownerId: uid[owner], stage: target, nextFollowUpAt: followUp, loseReason: lose,
          loseNote: lose && chance(0.5) ? "پس از دو هفته پیگیری، نتیجه‌ی مثبتی نگرفتیم." : null, createdAt,
        }).returning({ id: leads.id });
        // رویدادها
        let t = createdAt.getTime();
        await db.insert(leadEvents).values({ leadId: lead.id, requestId: reqId[reqIdx], type: "created", toStage: "queued", toOwner: uid[owner], actorId: uid[owner], at: new Date(t) });
        for (let p = 1; p < path.length; p++) {
          t += int(3, 30) * 3600_000;
          await db.insert(leadEvents).values({ leadId: lead.id, requestId: reqId[reqIdx], type: "stage", fromStage: path[p - 1], toStage: path[p], actorId: uid[owner], at: new Date(Math.min(t, now - 3600_000)) });
        }
        // تماس‌ها: هر مرحله‌ی پس از «در صف» یک تا چند تماس با نتیجهٔ مناسب
        const reached = STAGE_ORDER.indexOf(target === "lost" ? "negotiating" : target);
        const outcomesByStage: Record<string, string[]> = {
          contacted: ["no_answer", "unreachable", "talked", "no_answer", "talked"],
          negotiating: ["talked", "sent_offer", "interested", "talked"],
          draft: ["sent_offer", "interested", "interested"],
          lost: ["refused", "no_need", "no_answer", "no_answer"],
        };
        const callPlan: string[] = [];
        if (reached >= 2 || target === "lost") callPlan.push(...[pick(outcomesByStage.contacted), pick(outcomesByStage.contacted)]);
        if (reached >= 3) callPlan.push(...[pick(outcomesByStage.negotiating), pick(outcomesByStage.negotiating)]);
        if (reached >= 4) callPlan.push(pick(outcomesByStage.draft));
        if (target === "lost") callPlan.push(pick(outcomesByStage.lost));
        const cs = contactIds[si];
        for (const [ci, outcome] of callPlan.entries()) {
          const calledAt = stage === "contacted" && ci === callPlan.length - 1 && chance(0.4) ? ago(0, int(9, 13), int(0, 59)) : new Date(Math.min(createdAt.getTime() + (ci + 1) * int(20, 70) * 3600_000, now - 1800_000));
          await db.insert(callLogs).values({
            leadId: lead.id, supplierId: supId[si], contactId: cs.length ? pick(cs) : null, userId: uid[owner], calledAt, dateUnknown: chance(0.05), outcome: outcome as never,
            note: chance(0.85) ? pick(CALL_NOTES[outcome]) : null, source: "manual", createdAt: calledAt,
          });
          importRow++;
        }
        // پیام و یادداشت
        if (reached >= 2 && chance(0.7)) {
          for (const m of [pick(MESSAGES), pick(MESSAGES)]) await db.insert(leadNotes).values({ leadId: lead.id, supplierId: supId[si], contactId: cs.length ? pick(cs) : null, userId: uid[owner], kind: "message", channel: m.channel, direction: m.direction, body: m.body, createdAt: new Date(createdAt.getTime() + int(10, 60) * 3600_000) });
        }
        if (reached >= 3 && chance(0.6)) await db.insert(leadNotes).values({ leadId: lead.id, supplierId: supId[si], userId: uid[owner], kind: "note", body: pick(["قیمت ۱۰٪ بالاتر از رقبا ولی کیفیت بهتر است.", "تصمیم‌گیرنده مدیرعامل است؛ هفته‌ی بعد جلسه داریم.", "حتماً قرارداد کتبی می‌خواهند."]), createdAt: new Date(createdAt.getTime() + int(30, 90) * 3600_000) });
        leadList.push({ id: lead.id, reqIdx, supIdx: si, stage, owner });
      }
    }
  }

  /* ---------- ۷) توافق‌ها (همهٔ نوع ردیف، چند ماه، چند گیرنده) ---------- */
  console.log("توافق‌ها…");
  const wonLeads = leadList.filter((l) => l.stage === "won");
  const orgIds = ["triboon", "avisheh", "imaj", "yektanet"].map(orgId);
  const dealPlans: { lead?: typeof leadList[number]; supIdx: number; daysAgo: number; lines: { kind: "list_media" | "yektanet_panel" | "cash_received" | "other"; amount: number; listKind?: "reportage" | "backlink" }[]; extra?: Record<string, unknown>; by: string }[] = [];
  const dealAges = [3, 9, 15, 22, 36, 50, 64, 80, 95, 110];
  wonLeads.forEach((l, i) => dealPlans.push({
    lead: l, supIdx: l.supIdx, daysAgo: dealAges[i % dealAges.length],
    lines: i % 3 === 0 ? [{ kind: "list_media", amount: int(30, 120) * 1_000_000, listKind: "reportage" }, { kind: "yektanet_panel", amount: int(10, 40) * 1_000_000 }]
         : i % 3 === 1 ? [{ kind: "list_media", amount: int(40, 160) * 1_000_000, listKind: "backlink" }]
         : [{ kind: "yektanet_panel", amount: int(20, 90) * 1_000_000 }, { kind: "cash_received", amount: int(5, 20) * 1_000_000 }],
    by: l.owner,
  }));
  // توافق‌های بدون سرنخ (مثلاً از آرشیو) و حالت‌های ویژه
  const extraDeals = [
    { supIdx: 1, daysAgo: 4, lines: [{ kind: "list_media" as const, amount: 85_000_000, listKind: "reportage" as const }, { kind: "other" as const, amount: 5_000_000 }], by: "hadi", extra: { goods: "ماربل شیت ۶۰ متر", isAsset: true, usage: "unused", recipientOrgIds: [orgId("imaj")], note: "تحویل در انبار" } },
    { supIdx: 4, daysAgo: 28, lines: [{ kind: "list_media" as const, amount: 22_000_000, listKind: "backlink" as const }], by: "sara", extra: { goods: "قهوه ۲۰ کیلو", usage: "used", cashPaidAmount: 3_000_000, recipientOrgIds: orgIds.slice(0, 2) } },
    { supIdx: 14, daysAgo: 70, lines: [{ kind: "yektanet_panel" as const, amount: 40_000_000 }], by: "reza", extra: { resoldTo: "یک مشتری خارج از گروه", usage: "unknown", recipientOrgIds: [orgId("kousha")] } },
    { supIdx: 29, daysAgo: 100, lines: [{ kind: "list_media" as const, amount: 150_000_000, listKind: "reportage" as const }, { kind: "cash_received" as const, amount: 30_000_000 }], by: "hadi", extra: { note: "قرارداد سالانه" } },
  ];
  extraDeals.forEach((d) => dealPlans.push(d));
  const dealIds: string[] = [];
  const cookies: Record<string, string> = {};
  for (const d of dealPlans) {
    const cookie = (cookies[d.by] ??= await login(d.by, d.by === "hadi" ? "admin" : PASS));
    const created = await call(cookie, "/deals", "POST", {
      supplierId: supId[d.supIdx], leadId: d.lead?.id, dealDate: isoDay(ago(d.daysAgo)), recipientOrgIds: orgIds.slice(0, int(1, 2)),
      lines: d.lines, ...(d.extra ?? {}),
    }).catch((e: Error) => { console.warn("deal skipped:", e.message.slice(0, 160)); return null; });
    if (created) dealIds.push(created.id);
  }

  /* ---------- ۸) اعتبار تأمین‌کننده (مصرف بخشی از اعتبار) ---------- */
  console.log("اعتبار و حساب‌ها…");
  const balances = await call(adminCookie, "/credits", "GET").catch(() => []);
  for (const b of (balances as { supplierId: string; kind: "list_media" | "yektanet_panel"; balance: number }[]).slice(0, 6)) {
    if (b.balance > 1_000_000) await call(adminCookie, "/credits", "POST", { supplierId: b.supplierId, kind: b.kind, entryType: "consume", amount: Math.floor(b.balance * pick([0.2, 0.5, 0.8])), note: "مصرف رپورتاژ", occurredOn: isoDay(ago(int(1, 20))) }).catch(() => null);
  }
  if ((balances as unknown[]).length) { const b = (balances as { supplierId: string; kind: string }[])[0]; await call(adminCookie, "/credits", "POST", { supplierId: b.supplierId, kind: b.kind, entryType: "adjust", increases: true, amount: 5_000_000, note: "اصلاح دستی — هدیه‌ی همکاری", occurredOn: isoDay(ago(2)) }).catch(() => null); }

  /* ---------- ۹) حساب فی‌مابین: تعهدها، پرداخت‌ها، گفت‌وگو ---------- */
  const facilityPlans = [
    { sup: 1, direction: "received", assetKind: "goods", title: "تعهد تحویل ماربل شیت", amount: 85_000_000, basis: "contract", status: "active" },
    { sup: 4, direction: "received", assetKind: "goods", title: "قهوه‌ی دفتر — تهاتر سالانه", amount: 36_000_000, basis: "written", status: "active" },
    { sup: 3, direction: "given", assetKind: "media", title: "رپورتاژ و بنر برای هتل‌بوک", amount: 60_000_000, basis: "chat", status: "active" },
    { sup: 14, direction: "given", assetKind: "panel", title: "شارژ پنل یکتانت", amount: 40_000_000, basis: "invoice", status: "closed" },
    { sup: 7, direction: "received", assetKind: "service", title: "طراحی پک هدیه", amount: 25_000_000, basis: "verbal", status: "cancelled" },
    { sup: 29, direction: "received", assetKind: "service", title: "مشاوره حقوقی سالانه", amount: 150_000_000, basis: "contract", status: "active" },
  ] as const;
  for (const f of facilityPlans) {
    const fac = await call(adminCookie, `/accounts/${supId[f.sup]}/facilities`, "POST", { direction: f.direction, assetKind: f.assetKind, title: f.title, amount: f.amount, basis: f.basis, evidence: f.basis === "contract" ? "قرارداد شماره ۱۴۰۵/۱۲۰" : null, orgIds: [orgId("avisheh")], internalNote: "ثبت نمونه برای تست" }).catch((e: Error) => { console.warn("facility:", e.message.slice(0, 140)); return null; });
    if (!fac) continue;
    const usages = [{ amount: Math.floor(f.amount * 0.3), description: "تحویل مرحله‌ی اول" }, { amount: Math.floor(f.amount * 0.15), description: "تحویل مرحله‌ی دوم" }];
    for (const e of f.status === "cancelled" ? [] : usages) await call(adminCookie, `/accounts/${supId[f.sup]}/entries`, "POST", { facilityId: fac.id, type: "usage", ...e, occurredOn: isoDay(ago(int(2, 40))) }).catch((er: Error) => console.warn("entry:", er.message.slice(0, 140)));
    // پرداخت نقدی به تعهد خاصی وصل نمی‌شود
    await call(adminCookie, `/accounts/${supId[f.sup]}/entries`, "POST", { type: f.direction === "received" ? "payment_out" : "payment_in", amount: Math.floor(f.amount * 0.1), description: "پرداخت علی‌الحساب", occurredOn: isoDay(ago(int(3, 30))) }).catch((er: Error) => console.warn("payment:", er.message.slice(0, 140)));
    if (f.status === "active" && f.sup === 1) await call(adminCookie, `/accounts/${supId[f.sup]}/entries`, "POST", { facilityId: fac.id, type: "adjust", increases: false, amount: 2_000_000, description: "اصلاح مبلغ مرحله‌ی اول", occurredOn: isoDay(ago(2)) }).catch((er: Error) => console.warn("adjust:", er.message.slice(0, 140)));
    if (f.status === "closed") await call(adminCookie, `/accounts/facilities/${fac.id}/close`, "POST", { reason: "تسویه کامل شد" }).catch(() => null);
    if (f.status === "cancelled") await call(adminCookie, `/accounts/facilities/${fac.id}/cancel`, "POST", { reason: "منصرف شدیم" }).catch(() => null);
  }
  await call(adminCookie, `/accounts/${supId[1]}/comments`, "POST", { body: "لطفاً مبلغ تحویل مرحله‌ی دوم را تأیید کنید." }).catch(() => null);
  const cm = await call(adminCookie, `/accounts/${supId[4]}/comments`, "POST", { body: "فاکتور قهوه هنوز نرسیده." }).catch(() => null);
  if (cm?.id) await call(adminCookie, `/accounts/comments/${cm.id}/resolve`, "POST", {}).catch(() => null);

  // وضعیت تأیید طرف‌حساب: یکی تأییدشده، دو تا مورد اختلاف (طرف‌حساب از پورتال اعلام می‌کند)
  const accEntries = await db.execute<{ id: string }>(sql`select id from account_entries where type = 'usage' order by occurred_on desc limit 4`);
  if (accEntries[0]) await db.execute(sql`update account_entries set ack = 'confirmed', ack_at = now() where id = ${accEntries[0].id}`);
  if (accEntries[1]) await db.execute(sql`update account_entries set ack = 'disputed', ack_note = 'مبلغ تحویل‌شده با فاکتور ما نمی‌خواند', ack_at = now() where id = ${accEntries[1].id}`);
  if (accEntries[2]) await db.execute(sql`update account_entries set ack = 'disputed', ack_note = 'این مرحله هنوز تحویل نشده است', ack_at = now() - interval '2 days' where id = ${accEntries[2].id}`);

  /* ---------- ۱۰) کشف تأمین‌کننده ---------- */
  console.log("کشف…");
  const jobStates: { reqIdx: number; status: "done" | "failed" | "waiting_agent"; kind: "builtin" | "agent" }[] = [
    { reqIdx: 0, status: "done", kind: "builtin" }, { reqIdx: 3, status: "failed", kind: "builtin" }, { reqIdx: 7, status: "waiting_agent", kind: "agent" }, { reqIdx: 12, status: "done", kind: "agent" },
  ];
  for (const j of jobStates) {
    const [job] = await db.insert(discoveryJobs).values({
      requestId: reqId[j.reqIdx], status: j.status, query: REQUESTS[j.reqIdx].queries?.[0] ?? REQUESTS[j.reqIdx].title, kind: j.kind, aiScored: j.status === "done",
      log: j.status === "failed" ? ["ترب: ۱۲ نتیجه", "گوگل: خطای شبکه (timeout)"] : ["ترب: ۱۸ نتیجه", "ایمالز: ۹ نتیجه", "گوگل: ۱۴ نتیجه", "۶ کاندید پس از حذف تکراری‌ها"],
      startedBy: uid.hadi, startedAt: ago(int(1, 6)),
    }).returning({ id: discoveryJobs.id });
    if (j.status !== "done") continue;
    const names: [string, string, string, number, "pending" | "approved" | "rejected"][] = [
      ["هیتر‌مارکت", "heatermarket.ir", "تهران", 91, "pending"], ["گرمایش ایده‌آل", "idealheat.com", "تهران", 84, "pending"], ["بخاری‌پلاس", "bokharyplus.ir", "اصفهان", 77, "approved"],
      ["فروشگاه نور", "noorshop.ir", "کرج", 58, "rejected"], ["لوازم‌خانه آراد", "arad-home.ir", "تبریز", 44, "pending"], ["گرمابخش", "garmabakhsh.ir", "مشهد", 69, "pending"],
    ];
    for (const [name, domain, city, score, status] of names) {
      await db.insert(discoveryCandidates).values({
        jobId: job.id, requestId: reqId[j.reqIdx], name, domain, city, source: j.kind === "agent" ? "agent:Claude" : pick(["torob", "emalls", "google"]),
        evidence: `محصول مرتبط: ${REQUESTS[j.reqIdx].product ?? "—"}`, score, aiReason: score > 75 ? "محصول دقیقاً مطابق نیاز و فروشگاه فعال است." : score > 55 ? "نزدیک به نیاز؛ نیاز به بررسی بیشتر." : "ارتباط ضعیف با نیاز.",
        breakdown: [{ label: "تطابق کلیدواژه", value: Math.round(score * 0.4), max: 40 }, { label: "فعال بودن سایت", value: Math.round(score * 0.3), max: 30 }, { label: "سابقه‌ی همکاری", value: Math.round(score * 0.3), max: 30 }],
        agentLog: j.kind === "agent" ? { client: "Claude", queries: ["هیتر تابشی برقی فروشگاه"], sourcesVisited: ["google.com", "torob.com"], steps: ["جست‌وجو", "بازدید سایت", "بررسی قیمت"], evidenceUrls: [`https://${domain}`], reason: "فروشگاه فعال با موجودی" } : null,
        status, decidedBy: status === "pending" ? null : uid.hadi,
      }).onConflictDoNothing();
    }
  }

  /* ---------- ۱۱) کمیسیون و تسویه با همهٔ وضعیت‌ها ---------- */
  console.log("کمیسیون و تسویه…");
  await call(adminCookie, "/commissions/recompute", "POST", {}).catch(() => null);
  const periods = [...new Set((await db.execute<{ period: string }>(sql`select distinct period from commission_entries order by period`)).map((r) => r.period))];
  const statusByIndex = ["paid", "finance_approved", "manager_approved"] as const; // قدیمی‌ترین ماه‌ها بسته‌تر
  const current = periodOfIso(isoDay(new Date()));
  for (const p of periods) {
    await call(adminCookie, "/settlements/generate", "POST", { period: p }).catch((e: Error) => console.warn("generate", p, e.message.slice(0, 120)));
  }
  const closable = periods.filter((p) => p < current);
  for (const [i, p] of closable.entries()) {
    const status = statusByIndex[Math.min(closable.length - 1 - i, 2)] ?? "manager_approved";
    const list = await call(adminCookie, `/settlements?period=${p}`, "GET").catch(() => []);
    for (const s of (list.items ?? list) as { id: number | string }[]) {
      await call(mgrCookie, `/settlements/${s.id}/manager-approve`, "POST", {}).catch((e: Error) => console.warn("approve", e.message.slice(0, 100)));
      if (status === "finance_approved" || status === "paid") await call(finCookie, `/settlements/${s.id}/finance-approve`, "POST", {}).catch(() => null);
      if (status === "paid") await call(finCookie, `/settlements/${s.id}/pay`, "POST", { paidOn: isoDay(ago(5)), reference: `TRX-${int(10000, 99999)}` }).catch(() => null);
    }
  }

  const counts = await db.execute<{ t: string; n: number }>(sql`
    select 'requests' t, count(*)::int n from barter_requests union all select 'suppliers', count(*)::int from suppliers union all select 'contacts', count(*)::int from contacts
    union all select 'leads', count(*)::int from leads union all select 'calls', count(*)::int from call_logs union all select 'deals', count(*)::int from deals
    union all select 'ledger', count(*)::int from credit_ledger union all select 'facilities', count(*)::int from account_facilities union all select 'entries', count(*)::int from account_entries
    union all select 'commission_entries', count(*)::int from commission_entries union all select 'settlements', count(*)::int from settlements union all select 'candidates', count(*)::int from discovery_candidates`);
  console.log("\nآماده شد:", counts.map((c) => `${c.t}=${c.n}`).join("  "));
  console.log(`\nکاربرها (رمز همه ${PASS}؛ به‌جز hadi و mgr که رمزشان admin است):`);
  for (const u of MOCK_USERS) console.log(`  ${u.username.padEnd(10)} ${u.role.padEnd(11)} ${u.name}`);
  await close();
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
