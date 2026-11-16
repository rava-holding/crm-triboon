import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { barterRequests, leadNotes, leads, suppliers } from "./db/schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("archive stale leads (integration)", () => {
  const { db, close } = createDb(url!);
  const app = createApp({ db, secretKey: randomBytes(32), secureCookies: false });
  const call = (path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) =>
    app.request(`/api${path}`, {
      method: init.method ?? "GET",
      headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as any;
  let admin: string;
  const ids: Record<string, string> = {};
  const old = new Date(Date.now() - 30 * 86_400_000);

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    admin = (await call("/auth/login", { method: "POST", body: { username: "admin", password: "admin-pass-123" } })).headers.get("set-cookie")!.split(";")[0];
    const [req] = await db.insert(barterRequests).values({ code: "BTR-T1", title: "تست" }).returning({ id: barterRequests.id });
    const mk = async (key: string, stage: "queued" | "contacted" | "won", createdAt: Date, followUp: Date | null) => {
      const [s] = await db.insert(suppliers).values({ name: key, nameKey: key, domain: `${key}.ir` }).returning({ id: suppliers.id });
      const [l] = await db.insert(leads).values({ requestId: req.id, supplierId: s.id, stage, createdAt, nextFollowUpAt: followUp }).returning({ id: leads.id });
      ids[key] = l.id;
      return { s: s.id, l: l.id };
    };
    await mk("old", "contacted", old, new Date(Date.now() - 86_400_000));
    await mk("fresh", "queued", new Date(), null);
    const act = await mk("active", "contacted", old, new Date(Date.now() - 86_400_000));
    await db.insert(leadNotes).values({ leadId: act.l, supplierId: act.s, kind: "note", body: "یادداشت تازه" });
    await mk("won", "won", old, null);
  });
  afterAll(async () => { await close(); });

  it("dry run counts without changing anything; only admins may call it", async () => {
    const r = await json(await call("/leads/archive-stale", { method: "POST", cookie: admin, body: {} }));
    expect(r).toMatchObject({ dryRun: true, archive: 1, keep: 2, due_keep: 1 });
    const board = await json(await call("/leads/board", { cookie: admin }));
    expect(board.columns.contacted.total).toBe(2);
    expect((await call("/leads/archive-stale", { method: "POST", body: {} })).status).toBe(401);
  });

  it("archives only old idle active leads and hides them from board and dashboard", async () => {
    await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false } });
    const rows = await db.execute<{ id: string; archived_at: string | null; stage: string; next_follow_up_at: string | null }>(sql`select id, archived_at, stage, next_follow_up_at from leads`);
    const by = (k: string) => rows.find((x) => x.id === ids[k])!;
    expect(by("old").archived_at).not.toBeNull();
    expect(by("old").next_follow_up_at).toBeNull();
    expect(by("old").stage).toBe("contacted");
    expect(by("fresh").archived_at).toBeNull();
    expect(by("active").archived_at).toBeNull();
    expect(by("won").archived_at).toBeNull();
    const board = await json(await call("/leads/board", { cookie: admin }));
    expect(board.columns.contacted.total).toBe(1);
    expect(board.columns.won.total).toBe(1);
    const dash = await json(await call("/dashboard", { cookie: admin }));
    expect(dash.kpis.activeLeads).toBe(2);
    expect(dash.kpis.dueNow).toBe(1);
  });

  it("leadIds archives specific leads regardless of activity", async () => {
    await call("/leads/archive-stale", { method: "POST", cookie: admin, body: { dryRun: false, leadIds: [ids.fresh] } });
    const dash = await json(await call("/dashboard", { cookie: admin }));
    expect(dash.kpis.activeLeads).toBe(1);
  });
});
