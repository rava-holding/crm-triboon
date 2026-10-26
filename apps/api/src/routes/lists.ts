import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { barterListItems } from "../db/schema";
import { fail, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { activateList, listCounts, parseListWorkbook } from "../etl/lists";

const MAX_BYTES = 5 * 1024 * 1024;
const Meta = z.object({
  kind: z.enum(["reportage", "backlink"], { message: "نوع لیست نامعتبر است" }),
  title: z.string().trim().min(2, "عنوان را وارد کنید").max(100),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ اجرا نامعتبر است"),
});

export function listRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    .get("/", requirePerm("deals.view"), async (c) => {
      const rows = await listCounts(db);
      return c.json(rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, effectiveFrom: r.effective_from, isActive: r.is_active, items: r.items })));
    })

    /** آیا دامنه‌ای در لیست فعال است؟ برای نمایش «در لیست» کنار تأمین‌کننده. */
    .get("/:id/items", requirePerm("deals.view"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "لیست پیدا نشد");
      const items = await db.select({ domain: barterListItems.domain }).from(barterListItems).where(eq(barterListItems.listId, id)).orderBy(sql`1`);
      return c.json(items.map((i) => i.domain));
    })

    /** آپلود نسخهٔ تازه (multipart: file, kind, title, effectiveFrom)؛ نسخهٔ فعال قبلی بایگانی و تفاوت‌ها برگردانده می‌شود. */
    .post("/", requirePerm("settings.manage"), async (c) => {
      const form = await c.req.parseBody().catch(() => fail(400, "فرم نامعتبر است"));
      const file = form["file"];
      if (!(file instanceof File)) fail(400, "فایل اکسل را انتخاب کنید", { file: "الزامی است" });
      if (file.size > MAX_BYTES) fail(400, "فایل بزرگ‌تر از ۵ مگابایت است", { file: "حجم زیاد" });
      const meta = Meta.safeParse({ kind: form["kind"], title: form["title"], effectiveFrom: form["effectiveFrom"] });
      if (!meta.success) {
        const fields: Record<string, string> = {};
        for (const i of meta.error.issues) fields[String(i.path[0])] ??= i.message;
        fail(400, "ورودی نامعتبر است", fields);
      }
      const parsed = await parseListWorkbook(Buffer.from(await file.arrayBuffer())).catch(() => fail(400, "فایل اکسل خوانده نشد", { file: "نامعتبر" }));
      if (parsed.domains.length === 0) fail(400, "هیچ دامنهٔ معتبری در ستون اول پیدا نشد", { file: "خالی" });
      const res = await activateList(db, { ...meta.data, sourceFile: file.name, domains: parsed.domains, createdBy: c.var.user.id });
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "barter_list", entityId: String(res.list.id), after: { ...meta.data, count: res.count } });
      return c.json({
        id: res.list.id, count: res.count, skipped: parsed.skipped,
        diff: { previousCount: res.diff.previousCount, added: res.diff.added.length, removed: res.diff.removed.length,
                addedSample: res.diff.added.slice(0, 20), removedSample: res.diff.removed.slice(0, 20) },
      }, 201);
    });
}
