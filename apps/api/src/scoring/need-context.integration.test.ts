/**
 * snapshot نیاز در checkpoint job — DB ایزوله (TEST_DATABASE_URL).
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { barterRequests, discoveryJobs, users } from "../db/schema";
import { loadNeed } from "./need";
import { readJobNeedSnapshot, resolveJobNeed } from "./need-snapshot";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("need context snapshot", () => {
  const { db, close } = createDb(url!);
  const secretKey = randomBytes(32);
  const deps = { db, secretKey, secureCookies: false };
  let userId: string;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    userId = (await db.select({ id: users.id }).from(users).limit(1))[0].id;
  });

  afterAll(async () => { await close(); });

  it("resolveJobNeed snapshot ثابت می‌ماند پس از ویرایش نیاز در DB", async () => {
    const [req] = await db.insert(barterRequests).values({
      code: "NC-1", title: "نسخهٔ اول", status: "open", createdBy: userId,
      quantity: "۱۰ عدد", description: "الزام: فقط برند X",
    }).returning({ id: barterRequests.id });

    const [job] = await db.insert(discoveryJobs).values({
      requestId: req.id, status: "running", query: "q", attempts: 1,
    }).returning();

    const mine = and(eq(discoveryJobs.id, job.id), eq(discoveryJobs.attempts, 1), eq(discoveryJobs.status, "running"));
    const snap = await resolveJobNeed(deps, job, req.id, mine);
    expect(snap.title).toBe("نسخهٔ اول");
    expect(snap.quantity).toBe("۱۰ عدد");

    await db.update(barterRequests).set({ title: "نسخهٔ دوم", quantity: "۹۹ عدد" }).where(eq(barterRequests.id, req.id));

    const again = await resolveJobNeed(deps, job, req.id, mine);
    expect(again.title).toBe("نسخهٔ اول");
    expect(again.quantity).toBe("۱۰ عدد");

    const live = await loadNeed(db, req.id);
    expect(live.title).toBe("نسخهٔ دوم");
  });

  it("job قدیمی بدون needSnapshot: اولین resolve از DB پر می‌کند و بعد ثابت می‌ماند", async () => {
    const [req] = await db.insert(barterRequests).values({
      code: "NC-LEG", title: "قدیمی", status: "open", createdBy: userId,
    }).returning({ id: barterRequests.id });

    const [job] = await db.insert(discoveryJobs).values({
      requestId: req.id, status: "running", query: "q", attempts: 1, checkpoint: {},
    }).returning();

    expect(readJobNeedSnapshot(job)).toBeNull();
    const mine = and(eq(discoveryJobs.id, job.id), eq(discoveryJobs.attempts, 1), eq(discoveryJobs.status, "running"));
    await resolveJobNeed(deps, job, req.id, mine);
    expect(readJobNeedSnapshot(job)?.title).toBe("قدیمی");

    await db.update(barterRequests).set({ title: "ویرایش بعدی" }).where(eq(barterRequests.id, req.id));
    const frozen = await resolveJobNeed(deps, job, req.id, mine);
    expect(frozen.title).toBe("قدیمی");
  });
});