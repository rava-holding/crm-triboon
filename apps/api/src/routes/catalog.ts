import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { squashKey } from "@triboon/shared";
import { categories, organizations, productAliases, products } from "../db/schema";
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
    });
}
