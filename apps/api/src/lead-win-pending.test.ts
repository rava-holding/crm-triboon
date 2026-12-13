import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { BoardDto, PendingDealDto } from "@triboon/shared";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, leads, suppliers, users } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("Decoupled win & GET /deals/pending", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: {
        origin: "http://localhost",
        "sec-fetch-site": "same-origin",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  let cookie: string;
  let userId: string;
  let reqId: number;
  let supId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    cookie = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    userId = (await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")))[0]!.id;

    const [r] = await db.insert(barterRequests).values({ code: "WIN-1", title: "نیاز تست موفقیت", estimatedValue: 500_000_000 }).returning();
    const [s] = await db.insert(suppliers).values({ name: "شرکت تست موفق", nameKey: "شرکتتستموفق", domain: "win-test.ir" }).returning();
    reqId = r.id;
    supId = s.id;
  });

  afterAll(async () => { await close(); });

  it("moves lead directly to won, lists it in /deals/pending, allows revert before deal, and locks after deal", async () => {
    const [l] = await db.insert(leads).values({
      requestId: reqId,
      supplierId: supId,
      stage: "negotiating",
      ownerId: userId,
      nextFollowUpAt: new Date(Date.now() + 3_600_000),
    }).returning();

    // ۱) موفق‌شدن مستقیم بدون ثبت توافق مالی
    const winRes = await call(`/leads/${l.id}`, {
      method: "PATCH",
      cookie,
      body: { stage: "won", wonEstimatedAmount: 450_000_000, wonNote: "۱۰ لپ‌تاپ در ازای رپورتاژ" },
    });
    expect(winRes.status).toBe(200);

    // پیگیری پاک شده و روی بورد hasDeal=false است
    const board = (await (await call("/leads/board", { cookie })).json()) as BoardDto;
    const card = board.columns.won.cards.find((c) => c.id === l.id);
    expect(card).toBeTruthy();
    expect(card!.hasDeal).toBe(false);
    expect(card!.nextFollowUpAt).toBeNull();
    expect(card!.wonEstimatedAmount).toBe(450_000_000);
    expect(card!.wonNote).toBe("۱۰ لپ‌تاپ در ازای رپورتاژ");

    // در صف /deals/pending دیده می‌شود
    const pending1 = (await (await call("/deals/pending", { cookie })).json()) as PendingDealDto[];
    expect(pending1.some((p) => p.leadId === l.id && p.wonEstimatedAmount === 450_000_000 && p.wonNote === "۱۰ لپ‌تاپ در ازای رپورتاژ")).toBe(true);

    // ۲) برگرداندن از موفق پیش از ثبت توافق مجاز است و برآورد/یادداشت را پاک می‌کند
    const revertRes = await call(`/leads/${l.id}`, {
      method: "PATCH",
      cookie,
      body: { stage: "negotiating" },
    });
    expect(revertRes.status).toBe(200);
    const pending2 = (await (await call("/deals/pending", { cookie })).json()) as PendingDealDto[];
    expect(pending2.some((p) => p.leadId === l.id)).toBe(false);
    const [afterRevert] = await db.select().from(leads).where(eq(leads.id, l.id));
    expect(afterRevert.wonEstimatedAmount).toBeNull();
    expect(afterRevert.wonNote).toBeNull();

    // ۳) دوباره موفق می‌کنیم و سپس جزئیات توافق را ثبت می‌کنیم
    expect((await call(`/leads/${l.id}`, { method: "PATCH", cookie, body: { stage: "won", wonEstimatedAmount: 400_000_000 } })).status).toBe(200);
    const dealRes = await call("/deals", {
      method: "POST",
      cookie,
      body: {
        supplierId: supId,
        leadId: l.id,
        dealDate: "2026-12-13",
        lines: [{ kind: "list_media", listKind: "reportage", amount: 400_000_000 }],
      },
    });
    expect(dealRes.status).toBe(201);

    // دیگر در /deals/pending نیست و hasDeal=true شده
    const pending3 = (await (await call("/deals/pending", { cookie })).json()) as PendingDealDto[];
    expect(pending3.some((p) => p.leadId === l.id)).toBe(false);
    const board2 = (await (await call("/leads/board", { cookie })).json()) as BoardDto;
    expect(board2.columns.won.cards.find((c) => c.id === l.id)?.hasDeal).toBe(true);

    // ۴) بعد از ثبت توافق، برگرداندن مرحله ممنوع است
    const lockedRes = await call(`/leads/${l.id}`, {
      method: "PATCH",
      cookie,
      body: { stage: "negotiating" },
    });
    expect(lockedRes.status).toBe(400);
  });
});
