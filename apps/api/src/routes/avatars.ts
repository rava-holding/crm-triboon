import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { and, eq, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { can } from "@triboon/shared";
import { userAvatars, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { isUuid } from "../lib/validate";
import { requireAuth, sessionOnly } from "../auth/middleware";

const MAX = 1024 * 1024;
const TYPES: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) => b.subarray(0, 4).toString("hex") === "89504e47",
  "image/jpeg": (b) => b.subarray(0, 3).toString("hex") === "ffd8ff",
  "image/webp": (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP",
};

/** عکس پروفایل: هر کاربر عکس خودش را می‌گذارد؛ مدیر سیستم برای دیگران هم می‌تواند. */
export function avatarRoutes(deps: AppDeps) {
  const { db } = deps;
  const targetId = (c: { req: { param: (k: string) => string }; var: { user: { id: string; role: never } } }) => {
    const raw = c.req.param("userId");
    const id = raw === "me" ? c.var.user.id : raw;
    if (!isUuid(id)) fail(404, "کاربر پیدا نشد");
    if (id !== c.var.user.id && !can(c.var.user.role, "users.manage")) fail(403, "به این بخش دسترسی ندارید");
    return id;
  };
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    /** فهرست کاربرانی که عکس دارند (برای نمایش در همهٔ صفحه‌ها)؛ شرکت‌های گروه فقط عکس خودشان را می‌بینند. */
    .get("/", async (c) => {
      const me = c.var.user;
      const rows = await db.select({ id: users.id, name: users.name, at: userAvatars.updatedAt, hasPhoto: isNotNull(userAvatars.userId), pick: users.avatarPick }).from(users)
        .leftJoin(userAvatars, eq(userAvatars.userId, users.id))
        .where(and(or(isNotNull(userAvatars.userId), isNotNull(users.avatarPick)), can(me.role, "pipeline.work") ? sql`true` : eq(users.id, me.id)));
      return c.json(rows.map((r) => ({ id: r.id, name: r.name, at: r.at?.getTime() ?? 0, photo: r.hasPhoto, pick: r.pick })));
    })

    .get("/:userId", async (c) => {
      const id = c.req.param("userId");
      if (!isUuid(id)) fail(404, "پیدا نشد");
      const me = c.var.user;
      if (id !== me.id && !can(me.role, "pipeline.work")) fail(404, "پیدا نشد");
      const [a] = await db.select().from(userAvatars).where(eq(userAvatars.userId, id));
      if (!a) fail(404, "پیدا نشد");
      return new Response(new Uint8Array(a.data), { headers: { "content-type": a.mime, "x-content-type-options": "nosniff", "cache-control": "private, max-age=86400", "content-security-policy": "default-src 'none'; sandbox" } });
    })

    .put("/:userId", sessionOnly, bodyLimit({ maxSize: MAX + 100_000, onError: (c) => c.json({ error: "حجم عکس بیش از ۱ مگابایت است" }, 413) }), async (c) => {
      const id = targetId(c as never);
      const form = await c.req.parseBody().catch(() => fail(400, "فایل نامعتبر است"));
      const file = form["file"];
      if (!(file instanceof File)) fail(400, "عکسی ارسال نشد");
      if (file.size > MAX) fail(400, "حجم عکس بیش از ۱ مگابایت است");
      const buf = Buffer.from(await file.arrayBuffer());
      const mime = Object.entries(TYPES).find(([, ok]) => ok(buf))?.[0];
      if (!mime) fail(400, "فقط عکس PNG، JPG یا WebP مجاز است");
      const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, id));
      if (!u) fail(404, "کاربر پیدا نشد");
      await db.insert(userAvatars).values({ userId: id, mime, data: buf }).onConflictDoUpdate({ target: userAvatars.userId, set: { mime, data: buf, updatedAt: new Date() } });
      await audit(db, { actorId: c.var.user.id, action: "set_avatar", entity: "user", entityId: id, after: { size: buf.length } });
      return c.json({ ok: true, at: Date.now() });
    })

    /** انتخاب آواتار پیش‌فرض (۰ تا ۴۷)؛ عکس آپلودشده برداشته می‌شود تا انتخاب دیده شود. pick=null یعنی خودکار. */
    .put("/:userId/pick", sessionOnly, async (c) => {
      const id = targetId(c as never);
      const { pick } = await parseBody(c, z.object({ pick: z.number().int().min(0).max(47).nullable() }));
      const [u] = await db.update(users).set({ avatarPick: pick }).where(eq(users.id, id)).returning({ id: users.id });
      if (!u) fail(404, "کاربر پیدا نشد");
      if (pick !== null) await db.delete(userAvatars).where(eq(userAvatars.userId, id));
      await audit(db, { actorId: c.var.user.id, action: "set_avatar_pick", entity: "user", entityId: id, after: { pick } });
      return c.json({ ok: true });
    })

    .delete("/:userId", sessionOnly, async (c) => {
      const id = targetId(c as never);
      await db.delete(userAvatars).where(eq(userAvatars.userId, id));
      await audit(db, { actorId: c.var.user.id, action: "remove_avatar", entity: "user", entityId: id });
      return c.json({ ok: true });
    });
}
