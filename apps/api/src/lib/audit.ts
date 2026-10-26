import type { Db } from "../db/client";
import { auditLog } from "../db/schema";
import { currentTool, currentVia } from "./request-context";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function audit(
  db: Db | Tx,
  entry: { actorId: string | null; action: string; entity: string; entityId?: string; before?: unknown; after?: unknown },
) {
  await db.insert(auditLog).values({
    actorId: entry.actorId,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    via: currentVia(),
    tool: currentTool(),
  });
}
