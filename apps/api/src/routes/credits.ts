import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { CREDIT_KINDS, type CreditBalanceDto, type CreditKind } from "@triboon/shared";
import { creditLedger } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { isUuid } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";

const EntryBody = z.object({
  supplierId: z.string().refine(isUuid, "شناسهٔ تأمین‌کننده نامعتبر است"),
  kind: z.enum(CREDIT_KINDS),
  entryType: z.enum(["consume", "adjust"]),
  amount: z.number().int("مبلغ باید عدد صحیح تومان باشد").positive("مبلغ باید مثبت باشد").max(1e13),
  /** فقط برای adjust: مانده زیاد شود یا کم */
  increases: z.boolean().optional(),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ نامعتبر است").optional(),
  note: z.string().trim().max(500).optional(),
});

const BALANCE = sql`
  select s.id supplier_id, s.name supplier_name, l.kind,
         coalesce(sum(case when l.entry_type = 'grant' or (l.entry_type = 'adjust' and l.increases) then l.amount else 0 end), 0)::bigint granted,
         coalesce(sum(case when l.entry_type = 'consume' or (l.entry_type = 'adjust' and not l.increases) then l.amount else 0 end), 0)::bigint consumed
  from credit_ledger l join suppliers s on s.id = l.supplier_id`;

type Row = { supplier_id: string; supplier_name: string; kind: CreditKind; granted: string; consumed: string };
const toDto = (r: Row): CreditBalanceDto => ({
  supplierId: r.supplier_id, supplierName: r.supplier_name, kind: r.kind,
  granted: Number(r.granted), consumed: Number(r.consumed), balance: Number(r.granted) - Number(r.consumed),
});

export function creditRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    /** مانده‌ها؛ با supplierId فقط همان تأمین‌کننده، وگرنه همهٔ تأمین‌کننده‌های دارای مانده (بزرگ‌ترین اول). */
    .get("/", requirePerm("deals.view"), async (c) => {
      const supplierId = c.req.query("supplierId");
      if (supplierId && !isUuid(supplierId)) fail(400, "شناسهٔ تأمین‌کننده نامعتبر است");
      const rows = await db.execute<Row>(sql`${BALANCE} ${supplierId ? sql`where l.supplier_id = ${supplierId}` : sql``}
        group by s.id, s.name, l.kind ${supplierId ? sql`` : sql`having sum(case when l.entry_type = 'grant' or (l.entry_type = 'adjust' and l.increases) then l.amount else -l.amount end) <> 0`}`);
      return c.json(rows.map(toDto).sort((a, b) => b.balance - a.balance));
    })

    .post("/", requirePerm("deals.manage"), async (c) => {
      const body = await parseBody(c, EntryBody);
      const increases = body.entryType === "adjust" ? body.increases ?? true : false;
      const result = await db.transaction(async (tx) => {
        // قفل سطر تأمین‌کننده تا دو مصرف همزمان از مانده بیشتر نشود
        await tx.execute(sql`select id from suppliers where id = ${body.supplierId} for update`);
        const [bal] = await tx.execute<Row>(sql`${BALANCE} where l.supplier_id = ${body.supplierId} and l.kind = ${body.kind} group by s.id, s.name, l.kind`);
        const balance = bal ? Number(bal.granted) - Number(bal.consumed) : 0;
        if (body.entryType === "consume" && body.amount > balance) {
          fail(409, `مبلغ از مانده اعتبار (${balance.toLocaleString("en-US")} تومان) بیشتر است`, { amount: "بیشتر از مانده" });
        }
        const [row] = await tx.insert(creditLedger).values({
          supplierId: body.supplierId, kind: body.kind, entryType: body.entryType, amount: body.amount, increases,
          occurredOn: body.occurredOn ?? new Date().toISOString().slice(0, 10), note: body.note ?? null, createdBy: c.var.user.id,
        }).returning({ id: creditLedger.id });
        await audit(tx, { actorId: c.var.user.id, action: body.entryType, entity: "credit", entityId: String(row.id), after: body });
        return { id: row.id, balanceAfter: balance + (increases ? body.amount : -body.amount) };
      });
      return c.json(result, 201);
    })

    .get("/ledger", requirePerm("deals.view"), async (c) => {
      const supplierId = c.req.query("supplierId");
      if (!supplierId || !isUuid(supplierId)) fail(400, "supplierId الزامی است");
      const rows = await db.execute<{ id: string; kind: string; entry_type: string; amount: string; increases: boolean; occurred_on: string; note: string | null; deal_id: string | null }>(sql`
        select id, kind, entry_type, amount, increases, occurred_on::text, note, deal_id
        from credit_ledger where supplier_id = ${supplierId}
          and ${c.var.user.role === "specialist" ? sql`(deal_id is null or exists (select 1 from deals d where d.id = credit_ledger.deal_id and d.specialist_id = ${c.var.user.id}))` : sql`true`}
        order by occurred_on desc, id desc limit 200`);
      return c.json(rows.map((r) => ({ id: Number(r.id), kind: r.kind, entryType: r.entry_type, amount: Number(r.amount), increases: r.increases, occurredOn: r.occurred_on, note: r.note, dealId: r.deal_id })));
    });
}
