import { isRelatedListing } from "./product-intent";
import { bestTextMatch, discoveryDomainQualityReason, discoveryRejectReasonFa, normalizeFa, type CandidateFacts, type SupplierDataSource, type SupplierEvidenceReview } from "@triboon/shared";
import type { NeedContext } from "../scoring/need";
import type { RawCandidate } from "../scoring/rank";
import { isMarketplace } from "./sources";

const CONTACT_RE = /تماس|تلفن|آدرس|شماره|واتس|whatsapp|contact|about|درباره|پشتیبانی|support/i;
const ABOUT_RE = /درباره[\s_-]?ما|about[\s_-]?us/i;

/** قدرت شاهد فعلی — کمتر یعنی اولویت بالاتر برای enrich/خواندن سایت. */
export function evidenceStrength(raw: RawCandidate, facts?: Pick<CandidateFacts, "exactProduct" | "sameCategory">): number {
  let s = 0;
  if (raw.evidence?.length) s += 2 + Math.min(raw.evidence.length, 3);
  if (raw.siteText && raw.siteText.length > 80) s += 4;
  else if (raw.siteText) s += 2;
  if (raw.profileText && raw.profileText.length > 40) s += 3;
  if (raw.catalogProducts?.length) s += 2;
  if (raw.external && Object.keys(raw.external).length) s += 1;
  if (raw.seo?.referringHosts) s += 1;
  if (facts?.exactProduct) s += 3;
  else if (facts?.sameCategory) s += 1;
  return s;
}

/** مرتب‌سازی پایدار: شواهد ضعیف‌تر جلوتر، بدون به‌هم‌ریختن ترتیب برابر. */
export function sortByWeakEvidence<T>(items: T[], pick: (t: T) => RawCandidate, factsAt?: (t: T) => CandidateFacts | undefined): T[] {
  return [...items].map((item, i) => ({ item, i, w: evidenceStrength(pick(item), factsAt?.(item)) }))
    .sort((a, b) => a.w - b.w || a.i - b.i)
    .map((x) => x.item);
}

const norm = (s: string) => normalizeFa(s).toLowerCase();

function needTerms(need: NeedContext): string[] {
  const terms = new Set<string>();
  for (const g of need.groups) for (const t of g) {
    const w = norm(t).trim();
    if (w.length >= 2) terms.add(w);
    for (const p of w.split(/\s+/).filter((x) => x.length >= 3)) terms.add(p);
  }
  return [...terms];
}

function keywordHitsIn(h: string, terms: string[]): boolean {
  const n = norm(h);
  return terms.some((t) => n.includes(t));
}

function contactHints(site: string | null | undefined): boolean {
  if (!site) return false;
  return CONTACT_RE.test(site) || ABOUT_RE.test(site);
}

export function buildDataSources(raw: RawCandidate, facts: CandidateFacts): SupplierDataSource[] {
  const hasAi = !!(raw.external && Object.keys(raw.external).length);
  const hasCrm = !!(facts.exactProduct != null || facts.calls || facts.deals || facts.hasPhone || facts.crmCustomer != null);
  return [
    { id: "web_snippet", label: "شاهد وب", present: !!(raw.evidence?.length) },
    { id: "site_fetched", label: "متن سایت خوانده‌شده", present: !!(raw.siteText || facts.siteText) },
    { id: "company_profile", label: "تحقیق شرکت", present: !!raw.profileText },
    { id: "crm_internal", label: "دادهٔ داخلی CRM", present: hasCrm && !!raw.existingSupplierId },
    { id: "ai_scoring", label: "استنباط مدل امتیازدهی", present: hasAi },
    { id: "seo_check", label: "بررسی بک‌لینک/رپورتاژ", present: !!(raw.seo || facts.seo) },
  ];
}

export function assessSupplierEvidence(raw: RawCandidate, facts: CandidateFacts, need: NeedContext): SupplierEvidenceReview {
  const documented: string[] = [];
  const inferred: string[] = [];
  if (isMarketplace(raw.domain)) {
    return { status: "needs_review", documentedNotes: ["دامنهٔ شناخته‌شده به‌عنوان بازارچه"], inferredNotes: [], hardReject: true };
  }
  const quality = discoveryDomainQualityReason(raw.domain, raw.evidence);
  if (quality) {
    return { status: "needs_review", documentedNotes: [discoveryRejectReasonFa(quality)], inferredNotes: [], hardReject: true };
  }
  const terms = needTerms(need);
  const inEvidence = raw.evidence?.length ? raw.evidence.some(e => isRelatedListing(need.title, e.replace(/^«[^»]+»: */, ""))) : false;
  const inSite = raw.siteText ? isRelatedListing(need.title, raw.siteText) : false;
  const inCtx = facts.contextText ? keywordHitsIn(facts.contextText, terms) : false;
  const kw = inEvidence || inSite || inCtx;
  const contact = contactHints(raw.siteText ?? facts.siteText);
  const tm = facts.textMatch ?? bestTextMatch(need.groups, raw.name, raw.domain, ...(raw.evidence ?? []), raw.siteText, facts.contextText);

  if (raw.evidence?.length) documented.push("شاهد از جست‌وجو ثبت شده است");
  if (inEvidence) documented.push("کلیدواژهٔ نیاز در شاهد وب دیده شد");
  if (raw.siteText) documented.push("متن صفحهٔ اصلی سایت خوانده شده است");
  else if (!raw.siteText && !facts.siteText) documented.push("متن سایت هنوز خوانده نشده یا در دسترس نبوده (رد نمی‌شود)");
  if (inSite) documented.push("کلیدواژهٔ نیاز در متن سایت دیده شد");
  if (raw.profileText || facts.contextText) documented.push("توضیح فعالیت شرکت از تحقیق یا CRM موجود است");
  if (contact) documented.push("نشانهٔ تماس یا دربارهٔ ما در متن سایت دیده شد");
  if (facts.hasPhone) documented.push("شماره تماس در CRM ثبت شده است");

  let status: SupplierEvidenceReview["status"] = "needs_review";
  if (kw && (inSite || inEvidence) && (contact || raw.profileText || facts.hasPhone || tm >= 0.45)) status = "strong";
  else if (kw || tm >= 0.35) status = "partial";
  else if (tm >= 0.25) status = "partial";

  if (status === "needs_review" && !kw) inferred.push("ارتباط مستقیم محصول/خدمت با نیاز در دادهٔ موجود دیده نشد؛ نیازمند بررسی کارشناس");
  else if (status === "partial" && !contact) inferred.push("ارتباط متنی هست اما نشانهٔ تماس یا معرفی شرکت کامل نیست");

  return { status, documentedNotes: documented, inferredNotes: inferred };
}

export function applyPhase3Facts(raw: RawCandidate, facts: CandidateFacts, need: NeedContext, opts: { labels: boolean; check: boolean }): void {
  if (opts.labels) facts.dataSources = buildDataSources(raw, facts);
  if (opts.check) facts.evidenceReview = assessSupplierEvidence(raw, facts, need);
}