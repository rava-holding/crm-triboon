import { Hono } from "hono";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { ROLES, type UserDto } from "@triboon/shared";
import { organizations, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../lib/password";
import { requireAuth, requirePerm, sessionOnly } from "../auth/middleware";
import { deleteUserSessions } from "../auth/session";

const username = z.string().trim().toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, "۳ تا ۳۲ حرف لاتین کوچک، رقم یا . _ -");
const email = z.string().trim().toLowerCase().max(200).pipe(z.email("ایمیل نامعتبر است"));
const name = z.string().trim().min(2, "نام را کامل وارد کنید").max(80);
const password = z.string().min(MIN_PASSWORD_LENGTH, `رمز عبور حداقل ${MIN_PASSWORD_LENGTH} کاراکتر`).max(200);
const role = z.enum(ROLES, { message: "نقش نامعتبر است" });
const organizationId = z.number().int().positive().nullable();

const CreateBody = z.object({ username, name, role, password, organizationId: organizationId.default(null), email: email.nullish().transform((v) => v ?? null) });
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
    .use(requireAuth(deps), sessionOnly, requirePerm("users.manage"))
    .get("/", async (c) => {
      const rows = await db.select().from(users).orderBy(asc(users.createdAt));
      return c.json(rows.map(toDto));
    })
    .post("/", async (c) => {
      const body = await parseBody(c, CreateBody);
      await assertOrg(body.role, body.organizationId);
      const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.username, body.username));
      if (exists) fail(409, "این نام کاربری قبلاً ثبت شده است", { username: "تکراری است" });
      await assertEmailFree(body.email);

      const [created] = await db.insert(users).values({
        username: body.username, email: body.email, name: body.name, role: body.role,
        organizationId: body.organizationId, passwordHash: await hashPassword(body.password),
      }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "user", entityId: created.id, after: auditable(created) });
      return c.json(toDto(created), 201);
    })
    .patch("/:id", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "کاربر پیدا نشد");
      const body = await parseBody(c, UpdateBody);
      const [before] = await db.select().from(users).where(eq(users.id, id));
      if (!before) fail(404, "کاربر پیدا نشد");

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
      }).where(eq(users.id, id)).returning();

      if (body.isActive === false || body.password || (body.role && body.role !== before.role)) {
        await deleteUserSessions(db, id);
      }
      await audit(db, {
        actorId: c.var.user.id, action: body.password ? "update+password" : "update", entity: "user", entityId: id,
        before: auditable(before), after: auditable(after),
      });
      return c.json(toDto(after));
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
