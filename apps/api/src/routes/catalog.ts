import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { squashKey, type PurposeDto } from "@triboon/shared";
import { categories, organizations, productAliases, products, requestPurposes } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { requireAuth, requirePerm } from "../auth/middleware";

/** افزودن سریع محصول و سازمان هنگام ثبت نیاز؛ از ساخت تکراری (غلط املایی، فاصله، نیم‌فاصله) جلوگیری می‌شود. */
export function catalogRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    /** فهرست محصولات برای انتخاب در فرم نیاز؛ شرکت‌های گروه هم (بدون دیدن تأمین‌کننده‌ها) لازمش دارند. */
    .get("/products", requirePerm("requests.create"), async (c) => {
      const rows = await db.select({ id: products.id, name: products.name, categoryId: products.categoryId }).from(products).orderBy(products.name);
      return c.json(rows);
    })

    .post("/products", requirePerm("requests.create"), async (c) => {
      const body = await parseBody(c, z.object({ name: z.string().trim().min(2, "نام محصول را وارد کنید").max(80), categoryId: z.number().int().positive().nullable().optional() }));
      const key = squashKey(body.name);
      const all = await db.select({ id: products.id, name: products.name, categoryId: products.categoryId }).from(products);
      const hit = all.find((p) => squashKey(p.name) === key);
      if (hit) return c.json({ ...hit, existing: true });
      const [alias] = await db.select({ productId: productAliases.productId }).from(productAliases).where(eq(productAliases.key, key));
      if (alias) {
        const p = all.find((x) => x.id === alias.productId);
        if (p) return c.json({ ...p, existing: true });
      }
      if (body.categoryId) {
        const [ct] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, body.categoryId));
        if (!ct) fail(400, "دسته نامعتبر است", { categoryId: "نامعتبر" });
      }
      const [row] = await db.insert(products).values({ name: body.name, categoryId: body.categoryId ?? null }).returning({ id: products.id, name: products.name, categoryId: products.categoryId });
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "product", entityId: String(row.id), after: { name: row.name } });
      return c.json({ ...row, existing: false }, 201);
    })

    .post("/organizations", requirePerm("pipeline.work"), async (c) => {
      const body = await parseBody(c, z.object({ name: z.string().trim().min(2, "نام شرکت را وارد کنید").max(80) }));
      const key = squashKey(body.name);
      const all = await db.select({ id: organizations.id, name: organizations.name }).from(organizations);
      const hit = all.find((o) => squashKey(o.name) === key);
      if (hit) return c.json({ ...hit, existing: true });
      const code = `org-${Date.now().toString(36)}`;
      const [row] = await db.insert(organizations).values({ code, name: body.name }).returning({ id: organizations.id, name: organizations.name });
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "organization", entityId: String(row.id), after: { name: row.name } });
      return c.json({ ...row, existing: false }, 201);
    })

    /** هدف‌های نیاز (فقط برچسب). فرم ثبت نیاز فعال‌ها را نشان می‌دهد؛ تنظیمات همه را با تعداد نیازهای استفاده‌کننده. */
    .get("/purposes", requirePerm("requests.create"), async (c) => {
      const rows = await db.execute<{ key: string; label: string; sort_order: number; active: boolean; used: number }>(sql`
        select p.key, p.label, p.sort_order, p.active, (select count(*)::int from barter_requests r where r.purpose = p.key) used
        from request_purposes p order by p.sort_order, p.label`);
      // «نامشخص» فقط مقدار پیش‌فرضِ پشت صحنه است (انتخاب‌نکردن)؛ در فهرست نمی‌آید
      const all: PurposeDto[] = rows.filter((r) => r.key !== "unknown").map((r) => ({ key: r.key, label: r.label, sortOrder: r.sort_order, active: r.active, used: r.used }));
      return c.json(c.req.query("all") === "1" ? all : all.filter((p) => p.active));
    })

    .post("/purposes", requirePerm("pipeline.work"), async (c) => {
      const body = await parseBody(c, z.object({ label: z.string().trim().min(2, "نام هدف را وارد کنید").max(40) }));
      const key = squashKey(body.label);
      const all = await db.select().from(requestPurposes);
      const hit = all.find((p) => squashKey(p.label) === key);
      if (hit) {
        // هدفِ غیرفعال با همین نام دوباره فعال می‌شود
        if (!hit.active) await db.update(requestPurposes).set({ active: true }).where(eq(requestPurposes.key, hit.key));
        return c.json({ key: hit.key, label: hit.label, existing: true });
      }
      const [row] = await db.insert(requestPurposes).values({
        key: `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, label: body.label, sortOrder: Math.max(0, ...all.map((p) => p.sortOrder)) + 1,
      }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "request_purpose", entityId: row.key, after: { label: row.label } });
      return c.json({ key: row.key, label: row.label, existing: false }, 201);
    })

    .patch("/purposes/:key", requirePerm("settings.manage"), async (c) => {
      const body = await parseBody(c, z.object({ label: z.string().trim().min(2, "نام هدف را وارد کنید").max(40).optional(), active: z.boolean().optional(), sortOrder: z.number().int().min(0).max(1000).optional() }));
      const key = c.req.param("key");
      const [cur] = await db.select().from(requestPurposes).where(eq(requestPurposes.key, key));
      if (!cur) fail(404, "هدف پیدا نشد");
      if (body.label && squashKey(body.label) !== squashKey(cur.label)) {
        const all = await db.select().from(requestPurposes);
        if (all.some((p) => p.key !== key && squashKey(p.label) === squashKey(body.label!))) fail(409, "هدفی با این نام هست", { label: "تکراری" });
      }
      if (body.active === false && key === "unknown") fail(400, "هدف «نامشخص» پیش‌فرض است و غیرفعال نمی‌شود");
      const [row] = await db.update(requestPurposes).set(body).where(eq(requestPurposes.key, key)).returning();
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "request_purpose", entityId: key, before: { label: cur.label, active: cur.active }, after: body });
      return c.json({ key: row.key, label: row.label, active: row.active, sortOrder: row.sortOrder });
    });
}
