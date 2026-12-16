import { Hono } from "hono";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { ROLES, type UserDto } from "@triboon/shared";
import { organizations, sessions, users, passwordResets } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { randomBytes } from "node:crypto";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../lib/password";
import { requireAuth, requirePerm, sessionOnly } from "../auth/middleware";
import { sendPasswordLink } from "./password-reset";
import { deleteUserSessions } from "../auth/session";

const username = z.string().trim().toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, "۳ تا ۳۲ حرف لاتین کوچک، رقم یا . _ -");
const email = z.string().trim().toLowerCase().max(200).pipe(z.email("ایمیل نامعتبر است"));
const name = z.string().trim().min(2, "نام را کامل وارد کنید").max(80);
const password = z.string().min(MIN_PASSWORD_LENGTH, `رمز عبور حداقل ${MIN_PASSWORD_LENGTH} کاراکتر`).max(200);
const role = z.enum(ROLES, { message: "نقش نامعتبر است" });
const organizationId = z.number().int().positive().nullable();

const CreateBody = z.object({ username, name, role, password: password.optional(), organizationId: organizationId.default(null), email: email.nullish().transform((v) => v ?? null) });
const UpdateBody = z.object({
  name: name.optional(),
  email: email.nullable().optional(),
  role: role.optional(),
  organizationId: organizationId.optional(),
  isActive: z.boolean().optional(),
  password: password.optional(),
});

const toDto = (u: typeof users.$inferSelect): UserDto => ({
  id: u.id, username: u.username, email: u.email, name: u.name, role: u.role,
  organizationId: u.organizationId, isActive: u.isActive,
  lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
});

/** نسخهٔ قابل ثبت در audit (بدون هش رمز). */
const auditable = (u: typeof users.$inferSelect) => {
  const { passwordHash: _omit, ...rest } = u;
  return rest;
};

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function userRoutes(deps: AppDeps) {
  const { db } = deps;

  /** ایمیل یکتاست (بازیابی رمز به آن می‌رود)؛ خودِ کاربر در ویرایش مستثناست. */
  const assertEmailFree = async (value: string | null | undefined, selfId?: string) => {
    if (!value) return;
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, value));
    if (dup && dup.id !== selfId) fail(409, "این ایمیل قبلاً برای کاربر دیگری ثبت شده است", { email: "تکراری است" });
  };

  const assertOrg = async (role: string, orgId: number | null) => {
    if (role === "org_member" && orgId === null) fail(400, "ورودی نامعتبر است", { organizationId: "برای نقش «شرکت گروه» سازمان را انتخاب کنید" });
    if (orgId !== null) {
      const [org] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, orgId));
      if (!org) fail(400, "ورودی نامعتبر است", { organizationId: "سازمان پیدا نشد" });
    }
  };

  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("users.manage"))
    .get("/", async (c) => {
      const rows = await db.select().from(users).where(isNull(users.deletedAt)).orderBy(desc(users.isActive), asc(users.createdAt), asc(users.id));
      return c.json(rows.map(toDto));
    })
    .post("/", async (c) => {
      const body = await parseBody(c, CreateBody);
      // توکن API/MCP رمز نمی‌گذارد و نقش مدیر نمی‌دهد؛ کاربر با لینک ایمیلی خودش رمز می‌گذارد
      const viaToken = !!c.var.token;
      if (viaToken) {
        if (body.password) fail(403, "رمز از طریق API/MCP تعیین نمی‌شود؛ لینک تعیین رمز به ایمیل کاربر فرستاده می‌شود");
        if (body.role === "admin") fail(403, "ساخت مدیر سیستم فقط از داخل پنل ممکن است");
        if (!body.email) fail(400, "ورودی نامعتبر است", { email: "برای ارسال لینک تعیین رمز، ایمیل لازم است" });
      } else if (!body.password) fail(400, "ورودی نامعتبر است", { password: `رمز عبور حداقل ${MIN_PASSWORD_LENGTH} کاراکتر` });
      await assertOrg(body.role, body.organizationId);
      const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.username, body.username));
      if (exists) fail(409, "این نام کاربری قبلاً ثبت شده است", { username: "تکراری است" });
      await assertEmailFree(body.email);

      const [created] = await db.insert(users).values({
        username: body.username, email: body.email, name: body.name, role: body.role,
        organizationId: body.organizationId, passwordHash: await hashPassword(body.password ?? randomBytes(32).toString("base64url")),
      }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "user", entityId: created.id, after: auditable(created) });
      let inviteSent = false;
      if (viaToken && created.email) inviteSent = await sendPasswordLink(db, { id: created.id, name: created.name, email: created.email }, "invite").catch((e) => { console.error("ارسال دعوت ناموفق:", e); return false; });
      return c.json({ ...toDto(created), ...(viaToken ? { inviteSent } : {}) }, 201);
    })
    .patch("/:id", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "کاربر پیدا نشد");
      const body = await parseBody(c, UpdateBody);
      const [before] = await db.select().from(users).where(and(eq(users.id, id), isNull(users.deletedAt)));
      if (!before) fail(404, "کاربر پیدا نشد");

      if (c.var.token) {
        if (body.password) fail(403, "رمز از طریق API/MCP تغییر نمی‌کند؛ از «ارسال لینک تعیین رمز» استفاده کنید");
        if (before.role === "admin") fail(403, "ویرایش مدیر سیستم فقط از داخل پنل ممکن است");
        if (body.role === "admin") fail(403, "دادن نقش مدیر سیستم فقط از داخل پنل ممکن است");
      }
      const self = id === c.var.user.id;
      if (self && body.isActive === false) fail(400, "نمی‌توانید حساب خودتان را غیرفعال کنید");
      if (self && body.role && body.role !== before.role) fail(400, "نمی‌توانید نقش خودتان را تغییر دهید");

      const nextRole = body.role ?? before.role;
      const nextOrg = body.organizationId !== undefined ? body.organizationId : before.organizationId;
      await assertOrg(nextRole, nextOrg);
      await assertEmailFree(body.email, id);

      const [after] = await db.update(users).set({
        name: body.name, email: body.email, role: body.role, organizationId: body.organizationId, isActive: body.isActive,
        passwordHash: body.password ? await hashPassword(body.password) : undefined,
        updatedAt: new Date(),
      }).where(and(eq(users.id, id), isNull(users.deletedAt))).returning();
      if (!after) fail(404, "کاربر پیدا نشد");

      if (body.isActive === false || body.password || (body.role && body.role !== before.role)) {
        await deleteUserSessions(db, id);
      }
      await audit(db, {
        actorId: c.var.user.id, action: body.password ? "update+password" : "update", entity: "user", entityId: id,
        before: auditable(before), after: auditable(after),
      });
      return c.json(toDto(after));
    })
    /** حذف منطقی فقط برای حساب غیرفعال؛ سوابق مالی و عملیاتی دست‌نخورده می‌مانند. */
    .delete("/:id", sessionOnly, async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "کاربر پیدا نشد");
      if (id === c.var.user.id || id === c.var.user.impersonator?.id) fail(400, "نمی‌توانید حساب خودتان را حذف کنید");

      await db.transaction(async (tx) => {
        const [before] = await tx.select().from(users)
          .where(and(eq(users.id, id), isNull(users.deletedAt))).for("update");
        if (!before) fail(404, "کاربر پیدا نشد");
        if (before.isActive) fail(409, "پیش از حذف، کاربر را غیرفعال کنید");
        const now = new Date();
        const [after] = await tx.update(users).set({ isActive: false, deletedAt: now, updatedAt: now })
          .where(eq(users.id, id)).returning();
        await tx.delete(sessions).where(or(eq(sessions.userId, id), eq(sessions.impersonatorId, id)));
        await tx.delete(passwordResets).where(eq(passwordResets.userId, id));
        await audit(tx, { actorId: c.var.user.id, action: "delete", entity: "user", entityId: id,
          before: auditable(before), after: auditable(after) });
      });
      return c.body(null, 204);
    })
    /** لینک تعیین رمز را به ایمیل کاربر می‌فرستد (برای کاربر تازه یا کسی که رمزش را فراموش کرده). */
    .post("/:id/send-password-link", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "کاربر پیدا نشد");
      const [u] = await db.select().from(users).where(and(eq(users.id, id), isNull(users.deletedAt)));
      if (!u) fail(404, "کاربر پیدا نشد");
      if (c.var.token && u.role === "admin") fail(403, "برای مدیر سیستم فقط از داخل پنل ممکن است");
      if (!u.email) fail(400, "این کاربر ایمیل ندارد");
      if (!u.isActive) fail(400, "کاربر غیرفعال است");
      const sent = await sendPasswordLink(db, { id: u.id, name: u.name, email: u.email }, "reset").catch(() => false);
      await audit(db, { actorId: c.var.user.id, action: "send-password-link", entity: "user", entityId: id, after: { sent } });
      if (!sent) fail(400, "ارسال ایمیل ممکن نشد؛ تنظیمات SMTP و آدرس عمومی را بررسی کنید");
      return c.json({ ok: true });
    });
}

export function organizationRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireAuth(deps))
    .get("/", async (c) => {
      const rows = await deps.db.select({ id: organizations.id, code: organizations.code, name: organizations.name })
        .from(organizations).orderBy(asc(organizations.id));
      return c.json(rows);
    });
}
