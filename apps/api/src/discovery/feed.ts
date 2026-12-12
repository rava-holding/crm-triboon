import { desc, eq, sql } from "drizzle-orm";
import {
  DISCOVERY_ANALYSIS_MODE_LABELS,
  can,
  sanitizeConfig,
  type DiscoveryRunFeedItem,
} from "@triboon/shared";
import type { AppEnv } from "../context";
import type { Db } from "../db/client";
import { barterRequests, discoveryJobs, users } from "../db/schema";

export async function loadDiscoveryFeed(
  db: Db,
  user: AppEnv["Variables"]["user"],
  limit = 150,
): Promise<DiscoveryRunFeedItem[]> {
  const orgId = user.organizationId;
  const orgScoped = !can(user.role, "pipeline.work") && orgId != null;
  const rows = await db
    .select({
      jobId: discoveryJobs.id,
      requestId: discoveryJobs.requestId,
      title: barterRequests.title,
      startedAt: discoveryJobs.startedAt,
      finishedAt: discoveryJobs.finishedAt,
      profileSnapshot: discoveryJobs.profileSnapshot,
      startedByName: users.name,
    })
    .from(discoveryJobs)
    .innerJoin(barterRequests, eq(barterRequests.id, discoveryJobs.requestId))
    .leftJoin(users, eq(users.id, discoveryJobs.startedBy))
    .where(orgScoped ? eq(barterRequests.organizationId, orgId) : undefined)
    .orderBy(desc(sql`coalesce(${discoveryJobs.finishedAt}, ${discoveryJobs.startedAt})`), desc(discoveryJobs.id))
    .limit(limit);

  return rows.map((r) => {
    const snap = r.profileSnapshot ? sanitizeConfig(r.profileSnapshot) : null;
    const mode = snap?.discoveryRun?.analysisMode;
    const at = (r.finishedAt ?? r.startedAt).toISOString();
    return {
      jobId: r.jobId,
      requestId: r.requestId,
      title: r.title,
      at,
      startedByName: r.startedByName ?? null,
      analysisModeLabel:
        snap?.discoveryRun?.analysisExecution?.modeLabel
        ?? (mode ? DISCOVERY_ANALYSIS_MODE_LABELS[mode] : null),
    };
  });
}