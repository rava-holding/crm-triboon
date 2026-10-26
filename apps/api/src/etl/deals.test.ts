import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { applyCallImport } from "./apply";
import { planCallImport } from "./calls";
import { applyDealImport, planDealImport, type RawDeal } from "./deals";

let n = 1;
const deal = (o: Partial<RawDeal>): RawDeal => ({
  key: `t:${++n}`, sheet: "هادی", name: "قهوه ریو", dateIso: "2026-07-31", amount: 100_000, fromList: 100_000, offList: 0,
  goods: "قهوه", note: null, recipient: "تریبون", commissionTriboon: 2_000, commissionKousha: 2_000, ...o,
});

describe("planDealImport", () => {
  it("splits an amount into typed lines", () => {
    const plan = planDealImport([
      deal({ amount: 150, fromList: 100, offList: 50, goods: "وجه نقد" }),
      deal({ amount: 17, fromList: 0, offList: 17, note: "شارژ پنل یکتانت", name: "آشپزون" }),
      deal({ amount: 40, fromList: 0, offList: 40, goods: "چیز دیگر" }),
    ]);
    expect(plan.deals.map((d) => d.lines.map((l) => l.kind))).toEqual([
      ["list_media", "cash_received"], ["yektanet_panel"], ["other"],
    ]);
    expect(plan.mismatched).toEqual([]);
  });

  it("reports line totals that disagree with the amount, and rejects bad rows", () => {
    const plan = planDealImport([
      deal({ amount: 100, fromList: 60, offList: 0 }),
      deal({ dateIso: null }),
      deal({ amount: 0 }),
    ]);
    expect(plan.mismatched).toMatchObject([{ amount: 100, linesTotal: 60 }]);
    expect(plan.rejected.map((r) => r.reason)).toEqual(["bad_date", "bad_amount"]);
  });

  it("detects assets by the 3.5% rate, usage and resale from the text", () => {
    const [asset, plain, unused, resold] = planDealImport([
      deal({ amount: 1_000_000, fromList: 1_000_000, commissionTriboon: 35_000 }),
      deal({ amount: 1_000_000, fromList: 1_000_000, commissionTriboon: 20_000 }),
      deal({ note: "از لیست (استفاده نشده.)" }),
      deal({ goods: "دو ست شیرآلات به مهدی و عرفان فروخته شده" }),
    ]).deals;
    expect([asset.isAsset, plain.isAsset]).toEqual([true, false]);
    expect(unused.usage).toBe("unused");
    expect(resold.resoldTo).toBe("مهدی و عرفان");
  });

  it("maps known names with confidence and leaves the unsure ones as new suppliers", () => {
    const m = (name: string) => planDealImport([deal({ name })]).deals[0];
    expect(m("قهوه ریو")).toMatchObject({ supplierKey: "rio.coffee", match: "verified" });
    expect(m("کرمی پرینت")).toMatchObject({ match: "name" });
    expect(m("سفیر اسپرت")).toMatchObject({ match: "new", supplierKey: expect.stringMatching(/^name:/) });
  });
});

const url = process.env.TEST_DATABASE_URL;
describe.skipIf(!url)("applyDealImport (integration)", () => {
  it("links to the supplier, marks the lead won, grants credit, and is idempotent", async () => {
    const { db, close } = createDb(url!);
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await applyCallImport(db, planCallImport([{
      row: 2, beneficiary: "تریبون", at: new Date("2026-07-01T08:00:00Z"), owner: "هادی", site: "rio.coffee", product: "قهوه",
      contact: null, phone: null, note: "علاقه داشت",
    }]));

    const plan = planDealImport([
      deal({ amount: 300, fromList: 200, offList: 100, goods: "قهوه", note: "وجه نقد", commissionTriboon: 7, commissionKousha: null }),
      deal({ name: "شوکو برند", amount: 50, fromList: 50, sheet: "ایلیا" }),
    ]);
    const first = await applyDealImport(db, plan);
    expect(first).toMatchObject({ deals: { created: 2, skippedExisting: 0 }, suppliersCreated: ["شوکو برند"], leadsMarkedWon: 1, ledgerGrants: 2, usersCreated: ["ilya"] });
    expect(await applyDealImport(db, plan)).toMatchObject({ deals: { created: 0, skippedExisting: 2 }, ledgerGrants: 0, suppliersCreated: [] });

    const [r] = await db.execute<{ stage: string; period: string; legacy: string; lines: number; balance: string }>(sql`
      select (select stage from leads limit 1) stage,
             (select period from deals order by deal_date limit 1) period,
             (select legacy_commission_triboon::text from deals where legacy_commission_triboon = 7) legacy,
             (select count(*) from deal_lines)::int lines,
             (select sum(amount) from credit_ledger where entry_type = 'grant')::text balance`);
    expect(r).toEqual({ stage: "won", period: "1405-05", legacy: "7.000", lines: 3, balance: "250" });
    await close();
  });
});
