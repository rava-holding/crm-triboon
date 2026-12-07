import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { requireEnv } from "../env";
import { createDb, type Db } from "./client";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../../drizzle", import.meta.url));

export const runMigrations = (db: Db) => migrate(db, { migrationsFolder: MIGRATIONS_DIR });

const isMigrateCli = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMigrateCli) {
  const { db, close } = createDb(requireEnv("DATABASE_URL"));
  await runMigrations(db);
  await close();
  console.log("migrations applied");
}
