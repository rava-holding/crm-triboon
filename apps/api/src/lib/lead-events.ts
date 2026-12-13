import type { Db } from "../db/client";
import { leadEvents } from "../db/schema";
import { currentVia } from "./request-context";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface LeadEventInput {
  leadId: string; requestId: number;
  type: "created" | "stage" | "owner" | "deal" | "meeting" | "archived" | "unarchived" | "follow_up" | "snooze" | "contact" | "probability";
  fromStage?: string | null; toStage?: string | null; fromOwner?: string | null; toOwner?: string | null;
  actorId: string | null; note?: string | null;
}

/** تاریخچهٔ سرنخ؛ مبدأ (وب/MCP) از context درخواست می‌آید. */
export async function recordLeadEvents(db: Db | Tx, events: LeadEventInput[]): Promise<void> {
  if (!events.length) return;
  const via = currentVia();
  await db.insert(leadEvents).values(events.map((e) => ({
    leadId: e.leadId, requestId: e.requestId, type: e.type, fromStage: e.fromStage ?? null, toStage: e.toStage ?? null,
    fromOwner: e.fromOwner ?? null, toOwner: e.toOwner ?? null, actorId: e.actorId, via, note: e.note ?? null,
  })));
}
