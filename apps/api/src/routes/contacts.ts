import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { type ContactListDto } from "@triboon/shared";
import { contactToDto } from "../lib/contact-dto";
import { fail, type AppDeps, type AppEnv } from "../context";
import { toIso } from "../lib/time";
import { requireAuth, requirePerm } from "../auth/middleware";

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const intParam = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
const CHANNELS = ["tel", "whatsapp", "meet"] as const;

type Row = {
  id: string; name: string | null; role: string | null; channel: (typeof CHANNELS)[number]; phone: string | null; phone_raw: string | null;
  phone_extension: string | null; attn_name: string | null;
  supplier_id: string; supplier: string; domain: string | null; do_not_contact: boolean; calls: number; last_call_at: string | null;
};

/**
 * فهرست همهٔ مخاطب‌ها (شخص‌ها) از همهٔ تأمین‌کننده‌ها؛ ویرایش و افزودن از مسیرهای `/suppliers/:id/contacts` انجام می‌شود.
 * شمارهٔ تماس را فقط نقش‌های دارای suppliers.contacts.view می‌بینند.
 */
export function contactRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("suppliers.contacts.view"))

    .get("/", async (c) => {
      const q = c.req.query("q")?.trim();
      const supplierId = c.req.query("supplierId");
      const channel = c.req.query("channel");
      if (supplierId && !isUuid(supplierId)) fail(400, "شناسهٔ تأمین‌کننده نامعتبر است");
      const conds = [sql`true`];
      if (supplierId) conds.push(sql`ct.supplier_id = ${supplierId}`);
      if (channel && (CHANNELS as readonly string[]).includes(channel)) conds.push(sql`ct.channel = ${channel}`);
      if (c.req.query("hasPhone") === "1") conds.push(sql`ct.phone is not null`);
      if (q) {
        const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
        conds.push(sql`(ct.name ilike ${like} or ct.role ilike ${like} or ct.phone ilike ${like} or ct.phone_raw ilike ${like} or s.name ilike ${like} or s.domain ilike ${like})`);
      }
      const where = sql.join(conds, sql` and `);
      const limit = Math.min(100, intParam(c.req.query("limit")) || 40);
      const offset = intParam(c.req.query("offset")) ?? 0;
      const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from contacts ct join suppliers s on s.id = ct.supplier_id where ${where}`);
      const rows = await db.execute<Row>(sql`
        select ct.id, ct.name, ct.role, ct.channel, ct.phone, ct.phone_raw, ct.phone_extension, ct.attn_name,
               s.id supplier_id, s.name supplier, s.domain, s.do_not_contact,
               coalesce(k.calls, 0) calls, k.last_call_at
        from contacts ct
        join suppliers s on s.id = ct.supplier_id
        left join lateral (select count(*)::int calls, max(called_at) last_call_at from call_logs where contact_id = ct.id) k on true
        where ${where}
        order by (ct.name is not null) desc, ct.name, ct.id
        limit ${limit} offset ${offset}`);
      const out: ContactListDto = {
        total: n, limit, offset,
        items: rows.map((r) => ({
          ...contactToDto({
            id: r.id, name: r.name, role: r.role, channel: r.channel, phone: r.phone, phoneRaw: r.phone_raw,
            phoneExtension: r.phone_extension, attnName: r.attn_name,
          }),
          supplierId: r.supplier_id, supplierName: r.supplier, supplierDomain: r.domain, doNotContact: r.do_not_contact,
          calls: r.calls, lastCallAt: toIso(r.last_call_at),
        })),
      };
      return c.json(out);
    });
}
