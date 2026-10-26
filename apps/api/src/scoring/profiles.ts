import { eq } from "drizzle-orm";
import { defaultScoringConfig, sanitizeConfig, type ScoringConfig, type ScoringProfile } from "@triboon/shared";
import type { Db } from "../db/client";
import { scoringProfiles, users } from "../db/schema";

type Row = typeof scoringProfiles.$inferSelect;

export const toProfile = (r: Row, updatedBy: string | null = null): ScoringProfile => ({
  id: r.id, name: r.name, description: r.description, isDefault: r.isDefault, archived: r.archived, version: r.version,
  config: sanitizeConfig(r.config), updatedAt: r.updatedAt.toISOString(), updatedBy,
});

/** اگر هنوز هیچ پروفایلی نیست، پروفایل استاندارد ساخته می‌شود تا کشف همیشه یک پروفایل پیش‌فرض داشته باشد. */
export async function ensureDefaultProfile(db: Db): Promise<Row> {
  const [d] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.isDefault, true));
  if (d) return d;
  const [any] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.archived, false)).limit(1);
  if (any) {
    const [up] = await db.update(scoringProfiles).set({ isDefault: true }).where(eq(scoringProfiles.id, any.id)).returning();
    return up;
  }
  const [row] = await db.insert(scoringProfiles).values({ name: "استاندارد", description: "امتیازدهی پیش‌فرض تریبون؛ می‌توانید ویرایشش کنید یا پروفایل تازه بسازید.", config: defaultScoringConfig(), isDefault: true })
    .onConflictDoNothing().returning();
  if (row) return row;
  const [again] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.isDefault, true));
  return again;
}

export async function loadProfile(db: Db, id?: number | null): Promise<Row> {
  if (id) {
    const [p] = await db.select().from(scoringProfiles).where(eq(scoringProfiles.id, id));
    if (p && !p.archived) return p;
  }
  return ensureDefaultProfile(db);
}

export const userName = async (db: Db, id: string | null) => (id ? (await db.select({ n: users.name }).from(users).where(eq(users.id, id)))[0]?.n ?? null : null);

export type { ScoringConfig };
