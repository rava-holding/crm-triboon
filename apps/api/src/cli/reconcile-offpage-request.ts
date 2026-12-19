import { createDb } from "../db/client";
import { requireEnv } from "../env";
import { reconcileOffpageFactsForRequest } from "../discovery/reconcile-offpage-facts";

const requestId = Number(process.argv[2]);
if (!requestId) {
  console.error("Usage: reconcile-offpage-request <requestId>");
  process.exit(1);
}

const { db, close } = createDb(requireEnv("DATABASE_URL"));
const out = await reconcileOffpageFactsForRequest(db, requestId);
await close();
console.log(JSON.stringify(out));
process.exit(0);