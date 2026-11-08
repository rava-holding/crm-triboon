import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { squashKey, type CatalogTreeDto, type PurposeDto } from "@triboon/shared";
import { barterRequests, categories, organizations, productAliases, products, requestPurposes, supplierProducts } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { requireAuth, requirePerm } from "../auth/middleware";

/** افزودن سریع محصول و سازمان هنگام ثبت نیاز؛ از ساخت تکراری (غلط املایی، فاصله، نیم‌فاصله) جلوگیری می‌شود. */
export function catalogRoutes(deps: AppDeps) {
  const { db } = deps;
  /** نام دسته در کل یکتاست (squashKey)؛ excludeId برای تغییر نام خودش. */
  const assertCategoryName = async (name: string, excludeId?: number) => {
    const key = squashKey(name);
    const all = await db.select({ id: categories.id, name: categories.name }).from(categories);
    if (all.some((x) => x.id !== excludeId && squashKey(x.name) === key)) fail(409, "دسته‌ای با این نام هست", { name: "تکراری" });
  };
  /** والد باید دستهٔ سطح‌اول باشد (دسته‌بندی دوسطحی). */
  const assertTopLevel = async (parentId: number) => {
    const [p] = await db.select({ id: categories.id, parentId: categories.parentId }).from(categories).where(eq(categories.id, parentId));
    if (!p) fail(400, "دستهٔ والد نامعتبر است", { parentId: "نامعتبر" });
    if (p.parentId !== null) fail(400, "دسته‌بندی فقط دو سطح دارد؛ زیردسته نمی‌تواند والد باشد", { parentId: "سطح سوم مجاز نیست" });
  };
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

    /* ---------- مدیریت کاتالوگ: دسته‌ی دوسطحی، محصول، ادغام ---------- */
    .get("/tree", requirePerm("catalog.manage"), async (c) => {
      const cats = await db.execute<{ id: number; name: string; parent_id: number | null; sort_order: number; products: number }>(sql`
        select c.id, c.name, c.parent_id, c.sort_order, (select count(*)::int from products p where p.category_id = c.id) products
        from categories c order by c.sort_order, c.name`);
      const prods = await db.execute<{ id: number; name: string; category_id: number | null; suppliers: number; requests: number; aliases: string[] }>(sql`
        select p.id, p.name, p.category_id,
          (select count(*)::int from supplier_products sp where sp.product_id = p.id) suppliers,
          (select count(*)::int from barter_requests r where r.product_id = p.id) requests,
          array(select a.alias from product_aliases a where a.product_id = p.id order by a.alias) aliases
        from products p order by p.name`);
      const out: CatalogTreeDto = {
        categories: cats.map((r) => ({ id: r.id, name: r.name, parentId: r.parent_id, sortOrder: r.sort_order, products: r.products })),
        products: prods.map((r) => ({ id: r.id, name: r.name, categoryId: r.category_id, suppliers: r.suppliers, requests: r.requests, aliases: r.aliases })),
      };
      return c.json(out);
    })

    .post("/categories", requirePerm("catalog.manage"), async (c) => {
      const body = await parseBody(c, z.object({ name: z.string().trim().min(2, "نام دسته را وارد کنید").max(60), parentId: z.number().int().positive().nullable().optional() }));
      await assertCategoryName(body.name);
      if (body.parentId) await assertTopLevel(body.parentId);
      const [{ next }] = await db.execute<{ next: number }>(sql`select coalesce(max(sort_order), 0) + 1 next from categories`);
      const [row] = await db.insert(categories).values({ name: body.name, parentId: body.parentId ?? null, sortOrder: next }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "category", entityId: String(row.id), after: { name: row.name, parentId: row.parentId } });
      return c.json({ id: row.id, name: row.name, parentId: row.parentId }, 201);
    })

    .patch("/categories/:id", requirePerm("catalog.manage"), async (c) => {
      const id = Number(c.req.param("id"));
      const body = await parseBody(c, z.object({ name: z.string().trim().min(2, "نام دسته را وارد کنید").max(60).optional(), parentId: z.number().int().positive().nullable().optional(), sortOrder: z.number().int().min(0).max(100000).optional() }));
      const [cur] = Number.isInteger(id) ? await db.select().from(categories).where(eq(categories.id, id)) : [];
      if (!cur) fail(404, "دسته پیدا نشد");
      if (body.name !== undefined) await assertCategoryName(body.name, id);
      if (body.parentId !== undefined && body.parentId !== null) {
        if (body.parentId === id) fail(400, "دسته نمی‌تواند زیردستهٔ خودش باشد", { parentId: "نامعتبر" });
        await assertTopLevel(body.parentId);
        const [kids] = await db.execute<{ n: number }>(sql`select count(*)::int n from categories where parent_id = ${id}`);
        if (kids.n > 0) fail(409, "این دسته زیردسته دارد و نمی‌تواند خودش زیردسته شود", { parentId: "دارای زیردسته" });
      }
      const [row] = await db.update(categories).set(body).where(eq(categories.id, id)).returning();
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "category", entityId: String(id), before: { name: cur.name, parentId: cur.parentId }, after: { name: row.name, parentId: row.parentId } });
      return c.json({ id: row.id, name: row.name, parentId: row.parentId, sortOrder: row.sortOrder });
    })

    .delete("/categories/:id", requirePerm("catalog.manage"), async (c) => {
      const id = Number(c.req.param("id"));
      const [cur] = Number.isInteger(id) ? await db.select().from(categories).where(eq(categories.id, id)) : [];
      if (!cur) fail(404, "دسته پیدا نشد");
      const [u] = await db.execute<{ kids: number; prods: number; reqs: number }>(sql`select
        (select count(*)::int from categories where parent_id = ${id}) kids,
        (select count(*)::int from products where category_id = ${id}) prods,
        (select count(*)::int from barter_requests where category_id = ${id}) reqs`);
      if (u.kids) fail(409, "این دسته زیردسته دارد؛ اول آن‌ها را جابه‌جا یا حذف کنید");
      if (u.prods) fail(409, `${u.prods} محصول در این دسته است؛ اول آن‌ها را به دستهٔ دیگری ببرید`);
      if (u.reqs) fail(409, `${u.reqs} نیاز با این دسته ثبت شده و حذف نمی‌شود`);
      await db.delete(categories).where(eq(categories.id, id));
      await audit(db, { actorId: c.var.user.id, action: "delete", entity: "category", entityId: String(id), before: { name: cur.name, parentId: cur.parentId } });
      return c.json({ ok: true });
    })

    .patch("/products/:id", requirePerm("catalog.manage"), async (c) => {
      const id = Number(c.req.param("id"));
      const body = await parseBody(c, z.object({ name: z.string().trim().min(2, "نام محصول را وارد کنید").max(80).optional(), categoryId: z.number().int().positive().nullable().optional() }));
      const [cur] = Number.isInteger(id) ? await db.select().from(products).where(eq(products.id, id)) : [];
      if (!cur) fail(404, "محصول پیدا نشد");
      if (body.name !== undefined) {
        const key = squashKey(body.name);
        const all = await db.select({ id: products.id, name: products.name }).from(products);
        if (all.some((p) => p.id !== id && squashKey(p.name) === key)) fail(409, "محصولی با این نام هست؛ برای یکی‌کردن از «ادغام» استفاده کنید", { name: "تکراری" });
        const [al] = await db.select({ productId: productAliases.productId }).from(productAliases).where(eq(productAliases.key, key));
        if (al && al.productId !== id) fail(409, "این نام هم‌نامِ محصول دیگری است؛ برای یکی‌کردن از «ادغام» استفاده کنید", { name: "تکراری" });
      }
      if (body.categoryId) {
        const [ct] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, body.categoryId));
        if (!ct) fail(400, "دسته نامعتبر است", { categoryId: "نامعتبر" });
      }
      const patch = { ...(body.name !== undefined ? { name: body.name } : {}), ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}) };
      if (!Object.keys(patch).length) return c.json({ id, name: cur.name, categoryId: cur.categoryId });
      const [row] = await db.update(products).set(patch).where(eq(products.id, id)).returning();
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "product", entityId: String(id), before: { name: cur.name, categoryId: cur.categoryId }, after: { name: row.name, categoryId: row.categoryId } });
      return c.json({ id: row.id, name: row.name, categoryId: row.categoryId });
    })

    .delete("/products/:id", requirePerm("catalog.manage"), async (c) => {
      const id = Number(c.req.param("id"));
      const [cur] = Number.isInteger(id) ? await db.select().from(products).where(eq(products.id, id)) : [];
      if (!cur) fail(404, "محصول پیدا نشد");
      const [u] = await db.execute<{ sup: number; reqs: number }>(sql`select
        (select count(*)::int from supplier_products where product_id = ${id}) sup,
        (select count(*)::int from barter_requests where product_id = ${id}) reqs`);
      if (u.sup || u.reqs) fail(409, `این محصول برای ${u.sup} تأمین‌کننده و ${u.reqs} نیاز استفاده شده و حذف نمی‌شود؛ می‌توانید آن را در محصول دیگری ادغام کنید`);
      await db.delete(products).where(eq(products.id, id));
      await audit(db, { actorId: c.var.user.id, action: "delete", entity: "product", entityId: String(id), before: { name: cur.name, categoryId: cur.categoryId } });
      return c.json({ ok: true });
    })

    /** ادغام: همهٔ تأمین‌کننده‌ها و نیازهای محصول مبدأ به مقصد می‌روند و نام مبدأ هم‌نام مقصد می‌شود (ساخت دوبارهٔ همان نام ← مقصد). */
    .post("/products/:id/merge", requirePerm("catalog.manage"), async (c) => {
      const id = Number(c.req.param("id"));
      const { intoId } = await parseBody(c, z.object({ intoId: z.number().int().positive() }));
      if (id === intoId) fail(400, "محصول را نمی‌توان در خودش ادغام کرد", { intoId: "نامعتبر" });
      const [src] = Number.isInteger(id) ? await db.select().from(products).where(eq(products.id, id)) : [];
      if (!src) fail(404, "محصول پیدا نشد");
      const [dst] = await db.select().from(products).where(eq(products.id, intoId));
      if (!dst) fail(400, "محصول مقصد پیدا نشد", { intoId: "نامعتبر" });
      const moved = await db.transaction(async (tx) => {
        const sup = await tx.execute<{ n: number }>(sql`select count(*)::int n from supplier_products where product_id = ${id}`);
        const reqs = await tx.execute<{ n: number }>(sql`select count(*)::int n from barter_requests where product_id = ${id}`);
        await tx.execute(sql`insert into supplier_products (supplier_id, product_id) select supplier_id, ${intoId} from supplier_products where product_id = ${id} on conflict do nothing`);
        await tx.delete(supplierProducts).where(eq(supplierProducts.productId, id));
        await tx.update(barterRequests).set({ productId: intoId }).where(eq(barterRequests.productId, id));
        await tx.update(productAliases).set({ productId: intoId }).where(eq(productAliases.productId, id));
        // اگر مقصد دسته ندارد، دستهٔ مبدأ را می‌گیرد
        if (dst.categoryId == null && src.categoryId != null) await tx.update(products).set({ categoryId: src.categoryId }).where(eq(products.id, intoId));
        await tx.delete(products).where(eq(products.id, id));
        await tx.insert(productAliases).values({ key: squashKey(src.name), alias: src.name, productId: intoId }).onConflictDoUpdate({ target: productAliases.key, set: { productId: intoId, alias: src.name } });
        await audit(tx, { actorId: c.var.user.id, action: "merge", entity: "product", entityId: String(intoId), before: { id, name: src.name }, after: { intoId, name: dst.name, suppliers: sup[0].n, requests: reqs[0].n } });
        return { suppliers: sup[0].n, requests: reqs[0].n };
      });
      return c.json({ ok: true, intoId, ...moved });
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
