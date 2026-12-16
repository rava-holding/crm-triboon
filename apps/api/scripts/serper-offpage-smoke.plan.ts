/**
 * طرح Smoke Test Serper — بدون اجرای پولی تا تأیید صریح.
 * اجرا (فقط چاپ برنامه): pnpm tsx apps/api/scripts/serper-offpage-smoke.plan.ts
 */
import { planInitialOffpageQueries, planSupplementalOffpageQueries } from "@triboon/shared";

const DOMAINS = ["technolife.com", "afralland.com", "omdbox.com"] as const;
const BRANDS: Record<string, string> = {
  "technolife.com": "تکنولایف",
  "afralland.com": "افرالند",
  "omdbox.com": "عمدة باکس",
};

const queries: string[] = [];
for (const d of DOMAINS) {
  queries.push(...planInitialOffpageQueries(d, BRANDS[d]));
  queries.push(...planSupplementalOffpageQueries(d, BRANDS[d]).slice(0, 2));
}

const maxRequests = queries.length;
const maxCredits = maxRequests;
const usdPerCredit = Number(process.env.SMOKE_USD_PER_CREDIT ?? "0.001");
const maxUsd = maxCredits * usdPerCredit * 2;

console.log(JSON.stringify({
  environment: "isolated/staging only — NOT production",
  domains: DOMAINS,
  plannedRequests: maxRequests,
  hardCreditCap: maxCredits,
  maxUsdWithOneRetryFactor: maxUsd,
  relay: process.env.DISCOVERY_SEARCH_RELAY ?? "(from settings)",
  reservationControl: "budget_reservations + DRY_RUN reconcile separately",
  expected: "HTTP 200 organic results; zero HTTP 400 on quoted-domain patterns",
  queries,
}, null, 2));