import { requireEnv } from "../env";
import { createDb } from "../db/client";
import { applyCallImport, importCounts } from "./apply";
import { planCallImport, readCallLogs } from "./calls";
import { applyPartners, readPartners } from "./partners";

/** استفاده: tsx src/etl/cli.ts calls <file.xlsx> | partners <file.xlsx> [--dry] */
const [kind, file, ...flags] = process.argv.slice(2);
const dry = flags.includes("--dry");
if (!file || !["calls", "partners"].includes(kind)) {
  console.error("usage: etl <calls|partners> <file.xlsx> [--dry]");
  process.exit(1);
}

if (kind === "calls") {
  const plan = planCallImport(await readCallLogs(file));
  const count = (r: string) => plan.rejected.filter((x) => x.reason === r).length;
  console.log({
    imported: plan.rowsImported, rejected: { empty: count("empty"), no_supplier: count("no_supplier") },
    suppliers: plan.suppliers.size, requests: plan.requests.size, leads: plan.leads.size, flagged: plan.flagged,
  });
  if (!dry) {
    const { db, close } = createDb(requireEnv("DATABASE_URL"));
    console.log(await applyCallImport(db, plan));
    console.log("db now:", await importCounts(db));
    await close();
  }
} else {
  const partners = await readPartners(file);
  console.log({ partners: partners.length, withDomain: partners.filter((p) => p.domain).length });
  if (!dry) {
    const { db, close } = createDb(requireEnv("DATABASE_URL"));
    console.log(await applyPartners(db, partners));
    await close();
  }
}
