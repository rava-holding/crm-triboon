import { requireEnv } from "../env";
import { createDb } from "../db/client";
import { applyCallImport, importCounts } from "./apply";
import { planCallImport, readCallLogs } from "./calls";
import { applyDealImport, dealTotals, planDealImport, readMonthReportDeals, readOrdKhordadDeals } from "./deals";
import { activateList, parseListWorkbook, type ListKind } from "./lists";
import { applyPartners, readPartners } from "./partners";
import { applyLegacyCommissions, legacyTotals } from "./commissions";
import { applyPanelCharges, planPanelCharges, readPanelChargeFile } from "./yektanet";

/** استفاده: etl lists <file> <reportage|backlink> <عنوان> <YYYY-MM-DD> | etl calls <file> | yektanet <panel-charges.xls> | partners <file> | deals <ordibehesht-khordad.xlsx> <month05.xlsx> [--dry] */
const [kind, file, ...rest] = process.argv.slice(2);
const flags = rest.filter((f) => f.startsWith("--"));
const extra = rest.filter((f) => !f.startsWith("--"));
const dry = flags.includes("--dry");
if (kind === "commissions") {
  const { db, close } = createDb(requireEnv("DATABASE_URL"));
  console.log(await applyLegacyCommissions(db));
  console.log("totals:", await legacyTotals(db));
  await close();
  process.exit(0);
}
if (!file || !["calls", "partners", "deals", "lists", "yektanet"].includes(kind)) {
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
} else if (kind === "lists") {
  const [listKind, title, effectiveFrom] = extra as [ListKind, string, string];
  if (!["reportage", "backlink"].includes(listKind) || !title || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom ?? "")) {
    console.error("usage: etl lists <file> <reportage|backlink> <title> <YYYY-MM-DD>");
    process.exit(1);
  }
  const { domains, skipped } = await parseListWorkbook(file);
  console.log({ kind: listKind, title, domains: domains.length, skipped });
  if (!dry) {
    const { db, close } = createDb(requireEnv("DATABASE_URL"));
    const res = await activateList(db, { kind: listKind, title, effectiveFrom, sourceFile: file.split("/").pop(), domains });
    console.log({ id: res.list.id, count: res.count, added: res.diff.added.length, removed: res.diff.removed.length });
    await close();
  }
} else if (kind === "yektanet") {
  const plan = planPanelCharges(await readPanelChargeFile(file));
  console.log({ charges: plan.charges.length, rejected: plan.rejected, totalToman: plan.charges.reduce((s, c) => s + c.toman, 0), customers: [...new Set(plan.charges.map((c) => c.customer))] });
  if (!dry) {
    const { db, close } = createDb(requireEnv("DATABASE_URL"));
    console.log(await applyPanelCharges(db, plan));
    await close();
  }
} else if (kind === "deals") {
  const rows = [...(await readOrdKhordadDeals(file)), ...(await readMonthReportDeals(extra[0], "m05"))];
  const plan = planDealImport(rows);
  const by = (m: string) => plan.deals.filter((d) => d.match === m).length;
  console.log({ rows: rows.length, deals: plan.deals.length, rejected: plan.rejected, mismatched: plan.mismatched,
    matched: { verified: by("verified"), byNameOnly: by("name"), newSuppliers: by("new") },
    newSupplierNames: [...new Set(plan.deals.filter((d) => d.match === "new").map((d) => d.raw.name))],
    byNameOnlyNames: [...new Set(plan.deals.filter((d) => d.match === "name").map((d) => d.raw.name))] });
  if (!dry) {
    const { db, close } = createDb(requireEnv("DATABASE_URL"));
    console.log(await applyDealImport(db, plan));
    console.log("totals:", await dealTotals(db));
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
