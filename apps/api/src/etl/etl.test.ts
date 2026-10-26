import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { applyCallImport } from "./apply";
import { planCallImport, type RawCallRow } from "./calls";
import { applyPartners, rialTextToToman } from "./partners";
import { canonicalProduct, categoryOf } from "./products";

const t = (d: string) => new Date(`2026-09-${d}T08:00:00Z`);
let n = 1;
const row = (o: Partial<RawCallRow>): RawCallRow => ({
  row: ++n, beneficiary: "تریبون", at: t("10"), owner: "هادی", site: "sedastore.com", product: "میکروفون",
  contact: null, phone: null, note: "پاسخگو نبودند.", ...o,
});

describe("products", () => {
  it("merges real spelling variants", () => {
    expect(canonicalProduct("میکروفون و اسپیکر")!.name).toBe("میکروفون");
    expect(canonicalProduct("اسپرسو ساز")!.key).toBe(canonicalProduct("اسپرسوساز")!.key);
    expect(canonicalProduct("ماربل شیت و کف پوش")!.name).toBe("ماربل شیت و کفپوش");
    expect(canonicalProduct("زعفران و دستمال و پلاستیک و ...")!.name).toBe("زعفران و دستمال و پلاستیک");
    expect(canonicalProduct("-")).toBeNull();
  });
  it("categorizes with rule order", () => {
    expect(categoryOf("تجهیزات صنعتی آشپزخانه")).toBe("خانه و آشپزخانه");
    expect(categoryOf("اسپرسوساز")).toBe("خانه و آشپزخانه");
    expect(categoryOf("قهوه")).toBe("مواد غذایی");
    expect(categoryOf("اکانت هوش مصنوعی")).toBe("دیجیتال و اکانت");
    expect(categoryOf("دستگاه جوش اتومات طلا")).toBe("تجهیزات صنعتی");
    expect(categoryOf("چیز عجیب")).toBe("سایر");
  });
});

describe("planCallImport", () => {
  it("accounts for every row", () => {
    const rows = [
      row({}),
      row({ beneficiary: null, at: null, owner: null, site: null, product: null, contact: null, note: null }),
      row({ site: null }), // بدون سایت: ردشده
      row({ site: "روغن لادن", product: "روغن" }), // نام به‌جای دامنه
      row({ product: null }), // محصول از ردیف‌های دیگر همین سایت
      row({ site: "new-site.ir", product: null }), // محصول نامشخص
    ];
    const plan = planCallImport(rows);
    expect(plan.rejected.map((r) => r.reason).sort()).toEqual(["empty", "no_supplier"]);
    expect(plan.rowsImported + plan.rejected.length).toBe(rows.length);
    expect(plan.suppliers.has("sedastore.com")).toBe(true);
    expect([...plan.suppliers.values()].find((s) => s.name === "روغن لادن")?.domain).toBeNull();
    expect(plan.flagged.productInferred).toBe(1);
    expect(plan.flagged.productUnknown).toBe(1);
  });

  it("merges the same site and product into one lead, sorted by time", () => {
    const plan = planCallImport([
      row({ at: t("12"), note: "گفت یه چک کنم" }),
      row({ at: t("10"), note: "پاسخگو نبودند." }),
    ]);
    expect(plan.leads.size).toBe(1);
    const lead = [...plan.leads.values()][0];
    expect(lead.calls.map((c) => c.outcome)).toEqual(["no_answer", "talked"]);
    expect(lead.stage).toBe("contacted");
  });

  it("derives stages from outcomes", () => {
    const stage = (notes: string[]) => [...planCallImport(notes.map((note, i) => row({ note, at: t(String(10 + i)) }))).leads.values()][0];
    expect(stage(["پاسخگو نبودند."]).stage).toBe("queued");
    expect(stage(Array(4).fill("پاسخگو نبودند.")).stage).toBe("lost");
    expect(stage(["گفت بررسی میکنم", "تمایلی به تهاتر نداشت"])).toMatchObject({ stage: "lost", loseReason: "عدم تمایل به تهاتر" });
    expect(stage(["علاقه داشت و کمپین رو میبنده"]).stage).toBe("negotiating");
  });

  it("maps beneficiary to organization and purpose; unknown beneficiary is flagged", () => {
    const plan = planCallImport([row({ beneficiary: "کسب درآمد برای ایماژ" }), row({ beneficiary: null, site: "b.ir" })]);
    const reqs = [...plan.requests.values()];
    expect(reqs.find((r) => r.org === "imaj")).toMatchObject({ purpose: "revenue" });
    expect(reqs.find((r) => r.org === null)).toMatchObject({ purpose: "unknown" });
    expect(plan.flagged.noBeneficiary).toBe(1);
  });

  it("normalizes phones, shares contacts and keeps WhatsApp as a channel", () => {
    const plan = planCallImport([
      row({ contact: "خانم خیری", phone: 9127536927.0 }),
      row({ contact: "خانم خیری", phone: 9127536927.0 }),
      row({ contact: "-", phone: "واتس آپ" }),
      row({ contact: "ناقص", phone: 2012345 }),
    ]);
    const contacts = [...[...plan.suppliers.values()][0].contacts.values()];
    expect(contacts).toHaveLength(3);
    expect(contacts.find((c) => c.name === "خانم خیری")!.phone).toBe("09127536927");
    expect(contacts.find((c) => c.channel === "whatsapp")).toBeTruthy();
    expect(plan.flagged.invalidPhone).toBe(1);
  });

  it("sets a follow-up only for recent non-lost leads", () => {
    const plan = planCallImport([
      row({ site: "recent.ir", at: t("28"), note: "گفت یه چک کنم" }),
      row({ site: "old.ir", at: t("01"), note: "گفت یه چک کنم" }),
    ]);
    const by = (s: string) => plan.leads.get([...plan.leads.keys()].find((k) => k.endsWith(`#${s}`))!)!;
    expect(by("recent.ir").nextFollowUpAt?.toISOString()).toBe("2026-09-30T08:00:00.000Z");
    expect(by("old.ir").nextFollowUpAt).toBeNull();
  });
});

describe("partners", () => {
  it("converts rials to tomans", () => {
    expect(rialTextToToman("﷼۱۱٬۰۲۶٬۴۰۰٬۰۰۳")).toBe(1_102_640_000);
    expect(rialTextToToman(null)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("apply (integration)", () => {
  const { db, close } = createDb(url!);

  it("is idempotent and links everything", async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });

    const plan = planCallImport([
      row({ site: "rio.coffee", product: "قهوه", beneficiary: "سایر نیازهای ایماژ", contact: "خانم مرادی", phone: 9121112233, note: "علاقه داشت" }),
      row({ site: "rio.coffee", product: "قهوه", beneficiary: "سایر نیازهای ایماژ", at: t("11"), note: "پاسخگو نبودند." }),
      row({ site: "sedastore.com" }),
    ]);
    const first = await applyCallImport(db, plan);
    expect(first).toMatchObject({
      usersCreated: ["hadi"], suppliers: { created: 2 }, requests: { created: 2 }, leads: { created: 2 }, calls: { inserted: 3 },
    });

    const again = await applyCallImport(db, plan);
    expect(again).toMatchObject({
      usersCreated: [], suppliers: { created: 0, existing: 2 }, requests: { created: 0 }, leads: { created: 0, existing: 2 }, calls: { inserted: 0, skippedExisting: 3 },
    });

    const [counts] = await db.execute<{ calls: number; linked: number; contacts: number; codes: string }>(sql`
      select (select count(*) from call_logs)::int calls,
             (select count(*) from call_logs where lead_id is not null and supplier_id is not null)::int linked,
             (select count(*) from contacts)::int contacts,
             (select string_agg(code, ',' order by code) from barter_requests) codes`);
    expect(counts).toMatchObject({ calls: 3, linked: 3, contacts: 1, codes: "BTR-1001,BTR-1002" });

    // پارتنر روی تأمین‌کنندهٔ موجود (با دامنه) می‌نشیند و نام دامنه‌ای را فارسی می‌کند
    const rep = await applyPartners(db, [
      { name: "قهوه ریو", domain: "rio.coffee", advertiserId: "42", info: { category: null, totalToman: 5, netToman: 5, firstCooperation: null, lastCooperation: null, requesters: null } },
      { name: "نامبرلند", domain: null, advertiserId: "1052565", info: { category: "VIP", totalToman: 1_000_000_000, netToman: 1_000_000_000, firstCooperation: "مرداد ۱۴۰۴", lastCooperation: "مرداد ۱۴۰۴", requesters: null } },
    ]);
    expect(rep).toEqual({ created: 1, matchedByDomain: 1, matchedByName: 0 });
    const [rio] = await db.execute<{ name: string; yektanet_advertiser_id: string }>(sql`select name, yektanet_advertiser_id from suppliers where domain = 'rio.coffee'`);
    expect(rio).toEqual({ name: "قهوه ریو", yektanet_advertiser_id: "42" });
    await close();
  });
});
