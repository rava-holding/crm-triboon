/** فیلتر کیفیت دامنه/شاهد برای کشف B2B — بازارچه، دایرکتوری، مقاله */

const MARKETPLACE_ROOTS = [
  "basalam.com", "digikala.com", "torob.com", "emalls.ir", "snappshop.ir", "snappfood.ir",
  "azkivam.com", "hojrejo.ir", "homeservize.com", "omdbox.com", "buskool.com", "hoora.com", "divar.ir", "sheypoor.com", "amazon.com", "aliexpress.com",
];

const AGGREGATOR_ROOTS = ["babaomdeh.com", "salehabad.org", "salehabad.com", "parscenter.com", "yekboom.com", "iran-tejarat.com", "bartarinmashaghel.com", "eitaa.com", "neshan.org", "karshod.ir", "asnafyab.ir", "namayandehyab.com", "abadis.ir", "meidane.com", "niazpardaz.com", "wikiomde.com", "kojabehtarast.com", "itbazar.com", "avval.ir", "vista.ir", "niazerooz.com"];

const REGISTRATION_SERVICE = [/sabtkarimkhan\.com$/i, /^sabt[a-z0-9-]*\./i, /ثبت[- ]?برند/i];

const LISTING_PATH = /(?:^|\/)(?:t|ad|ads|article|articles|news|blog|mag|نیازمندی|آگهی)(?:\/|$)/i;
const VISTA_ARTICLE = /vista\.ir\/t\//i;

export type DiscoveryRejectReason = "marketplace" | "aggregator" | "listing" | "registration_service";

export function discoveryDomainQualityReason(domain: string, evidence?: string | string[] | null): DiscoveryRejectReason | null {
  const host = domain.replace(/^www\./i, "").toLowerCase();
  if (MARKETPLACE_ROOTS.some((m) => host === m || host.endsWith(`.${m}`))) return "marketplace";
  if (AGGREGATOR_ROOTS.some((m) => host === m || host.endsWith(`.${m}`))) return "aggregator";
  if (REGISTRATION_SERVICE.some((re) => re.test(host) || re.test(domain))) return "registration_service";
  const hay = [domain, ...(Array.isArray(evidence) ? evidence : evidence ? [evidence] : [])].join(" ");
  if (/zoomit\.ir\/product\/list\/|shahrsakhtafzar\.com\/fa\/price-list\//i.test(hay) || VISTA_ARTICLE.test(hay) || LISTING_PATH.test(hay)) return "listing";
  if (/niazerooz\.com|نیازمندی/i.test(hay) && !/shop|store|فروشگاه/i.test(hay)) return "listing";
  return null;
}

export function shouldRejectDiscoveryCandidate(domain: string, evidence?: string | string[] | null): boolean {
  return discoveryDomainQualityReason(domain, evidence) != null;
}

export function discoveryRejectReasonFa(reason: DiscoveryRejectReason): string {
  switch (reason) {
    case "marketplace": return "بازارچه یا پلتفرم فروش چندفروشنده";
    case "aggregator": return "دایرکتوری یا لیست آگهی";
    case "listing": return "صفحهٔ مقاله/آگهی، نه فروشگاه مستقل";
    case "registration_service": return "سرویس ثبت برند/شرکت، نه تأمین‌کنندهٔ محصول";
  }
}