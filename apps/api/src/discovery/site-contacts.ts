import { load } from "cheerio";
import { normalizePhone, squashKey } from "@triboon/shared";
import type { ExtractedContacts } from "./enrich-contact-types";

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹", AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latinDigits = (s: string) => s.replace(/[۰-۹٠-٩]/g, (d) => String(FA_DIGITS.includes(d) ? FA_DIGITS.indexOf(d) : AR_DIGITS.indexOf(d)));

const SOCIALS: [string, RegExp][] = [
  ["instagram", /^(www\.)?instagram\.com$/], ["telegram", /^(t\.me|telegram\.me|telegram\.dog)$/], ["linkedin", /^([a-z]+\.)?linkedin\.com$/], ["whatsapp", /^(wa\.me|(?:api\.|web\.|www\.|chat\.)?whatsapp\.com)$/],
  ["youtube", /^(www\.)?youtube\.com$/], ["aparat", /^(www\.)?aparat\.com$/], ["x", /^(www\.)?(twitter|x)\.com$/], ["facebook", /^(www\.)?facebook\.com$/],
  ["eitaa", /^(www\.)?eitaa\.com$/], ["rubika", /^(www\.)?rubika\.ir$/], ["bale", /^((?:www\.)?(?:ble\.ir|bale\.ai|bale\.ir))$/], ["soroush", /^(splus\.ir|sapp\.ir)$/],
];
export type SiteAddress = { label: string | null; text: string; source?: string };
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const emailPattern = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const phonePattern = /(?<!\d)(?:\+98|0098|0)(?:[\s().–—-]*\d){10}(?!\d)/g;
const contactPage = /contact|about|branch|stores|locations|تماس|درباره|ارتباط با ما|شعب|نمایندگی|نشانی/i;

export function socialOf(href: string) {
  try {
    let u = new URL(href);
    if (u.protocol === "tg:" && u.hostname === "resolve" && /^[\w]{3,}$/.test(u.searchParams.get("domain") ?? "")) {
      u = new URL("https://t.me/" + u.searchParams.get("domain"));
    }
    if (u.protocol === "whatsapp:" && u.hostname === "send") u = new URL("https://api.whatsapp.com/send" + u.search);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
    const platform = SOCIALS.find(([, re]) => re.test(u.hostname))?.[0];
    const path = u.pathname.replace(/\/+$/, "");
    if (!platform || !path || /^\/(?:share|sharer(?:\.php)?|shareArticle|intent|login|reel|p|posts?)(?:\/|$)/i.test(path)) return null;
    if (platform === "whatsapp" && (path === "/send" || u.hostname === "wa.me")) {
      const raw = path === "/send" ? u.searchParams.get("phone") : decode(path.slice(1));
      const phone = latinDigits(raw ?? "").replace(/[+\s()-]/g, "");
      if (/^\d{8,15}$/.test(phone)) return { platform, url: "https://wa.me/" + phone };
      if (!path.startsWith("/message/")) return null;
    }
    if (u.searchParams.has("url") || u.searchParams.has("text")) return null;
    return { platform, url: "https://" + u.hostname + path };
  } catch { return null; }
}

export function inspectSitePage(html: string, baseUrl: string) {
  const $ = load(html);
  const base = new URL(baseUrl);
  const phones = new Set<string>(), emails = new Set<string>(), subpages = new Set<string>();
  const socials = new Map<string, { platform: string; url: string }>();
  const addresses = new Map<string, SiteAddress>();
  const addPhone = (value: string) => {
    const phone = normalizePhone(latinDigits(value)).phone;
    if (phone) phones.add(phone);
  };
  const addSocial = (value: string) => {
    const social = socialOf(value);
    if (!social) return;
    socials.set(social.url.toLowerCase(), social);
    if (social.platform === "whatsapp" && /^https:\/\/wa\.me\/98\d{10}$/.test(social.url)) addPhone(social.url.split("/").at(-1)!);
  };
  const addAddress = (value: string, label: string | null = null) => {
    const text = clean(value.split(/(?:تلفن|شماره تماس|فکس|پست الکترونیکی|ایمیل|کد\s*پستی|(?:[—–|]\s*)?(?:\+98|۰|0)[\d۰-۹ -]{9,})/u)[0])
      .replace(/[\s،؛:|—–-]+$/u, "").slice(0, 400);
    if (text.length < 8 || !/\p{L}/u.test(text) || text.includes("@")) return;
    const key = squashKey(text);
    if (key && !addresses.has(key)) addresses.set(key, { label, text, source: baseUrl });
  };
  // Only business contact fields in structured data, never arbitrary numbers in scripts.
  function readEntity(value: unknown, depth = 0): void {
    if (!value || typeof value !== "object" || depth > 7) return;
    if (Array.isArray(value)) { for (const entry of value) readEntity(entry, depth + 1); return; }
    const obj = value as Record<string, unknown>;
    for (const k of ["@graph", "publisher", "provider", "mainEntity", "department", "branchOf"]) readEntity(obj[k], depth + 1);
    if (!/Organization|Business|Company|Corporation|Store|Clinic|Restaurant|Hotel|ContactPoint|ProfessionalService|EducationalInstitution/i.test(String(obj["@type"] ?? "")) && !obj.contactPoint) return;
    for (const [k,v] of Object.entries(obj)) {
      for (const item of Array.isArray(v) ? v : [v]) {
        if (k === "contactPoint" && item && typeof item === "object") readEntity({ "@type": "ContactPoint", ...item }, depth + 1);
        if (k === "telephone" && typeof item === "string") addPhone(item);
        if (k === "email" && typeof item === "string") for (const email of item.match(emailPattern) ?? []) emails.add(email.toLowerCase());
        if (k === "sameAs" && typeof item === "string") addSocial(item);
        if (k === "address") {
          if (typeof item === "string") addAddress(item);
          else if (item && typeof item.streetAddress === "string") {
            addAddress([...new Set([item.addressRegion, item.addressLocality, item.streetAddress].filter((x) => typeof x === "string" && x))].join("، "));
          }
        }
      }
    }
  }
  $('script[type="application/ld+json"]').each((_, el) => {
    try { readEntity(JSON.parse($(el).text())); } catch { /* malformed schema on one page */ }
  });
  $("script,style,noscript,svg,template,[hidden]").remove();
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href")!.trim();
    if (/^tel:/i.test(href)) { addPhone(decode(href.slice(4)).split(/[?;,]/)[0]); return; }
    if (/^mailto:/i.test(href)) {
      for (const email of decode(href.slice(7).split("?")[0]).match(emailPattern) ?? []) emails.add(email.toLowerCase());
      return;
    }
    let link: URL;
    try { link = new URL(href, base); } catch { return; }
    addSocial(link.href);
    if (!/^https?:$/.test(link.protocol) || link.username || link.password || link.port || link.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) return;
    if (contactPage.test(decode(link.pathname) + " " + $(el).text())) {
      link.hash = "";
      if (link.href !== base.href) subpages.add(link.href);
    }
  });
  $("br").replaceWith("\n");
  $("body p,li,div,section,address,td,h1,h2,h3").each((_, el) => { $(el).append("\n"); });
  $("body span,body a").each((_, el) => { $(el).after(" "); });
  const body = $("body").text();
  const text = latinDigits(body.replace(/https?:\/\/[^\s]+/gi, " ")).replace(/[\u200c-\u200f\u202a-\u202e]/g, "");
  for (const number of text.match(phonePattern) ?? []) addPhone(number);
  for (const email of text.match(emailPattern) ?? []) emails.add(email.toLowerCase());
  for (const url of body.match(/(?:https?:\/\/|www\.)?[a-z0-9.-]+\.(?:ir|me|com|ai)\/[a-z0-9_.+/?=&%-]+/gi) ?? []) {
    addSocial(/^https?:/i.test(url) ? url : "https://" + url);
  }
  const lines = body.split(/\n+/).map(clean).filter(Boolean);
  for (const [i, line] of lines.entries()) {
    const m = clean(line).match(/(?:^|\s)(نشانی|آدرس(?: دفتر(?: مرکزی)?| کارخانه| شعبه)?|دفتر مرکزی|شعبه[^:：]{0,28}|کارخانه)\s*[:：]\s*(.*)/u);
    if (m) addAddress(m[2] || lines[i + 1] || "", m[1]);
    else if (/^(?:آدرس|نشانی|دفتر مرکزی)$/.test(line)) addAddress(lines[i + 1] ?? "", line);
  }
  $('address,[itemprop="streetAddress"]').each((_, el) => {
    const raw = clean($(el).text());
    if (!/^(?:آدرس|نشانی|دفتر مرکزی)\s*[:：]/.test(raw) && /خیابان|کوچه|بلوار|پلاک|جاده|میدان|بزرگراه|شهرک|street|avenue/i.test(raw)) addAddress(raw);
  });
  const description = clean($('meta[name="description"]').attr("content") || $('meta[property="og:description"]').attr("content") || "");
  const activity = /تولید|فروش|ارائه|تامین|تأمین|توزیع|فعالیت|عرضه|خدمات|واردات|صادرات/;
  const snippet = lines.find((s) => s.length >= 30 && activity.test(s))
    ?? [clean($("h1").first().text()), clean($("title").text())].find((s) => s.length >= 12 && activity.test(s));
  const summary = (description.length >= 24 ? description : snippet)?.slice(0, 360) || null;
  if ($("form").filter((_, el) => $(el).find("textarea").length > 0 &&
    /تماس|پیام|ارتباط|contact|message/i.test($(el).text() + " " + ($(el).attr("id") ?? ""))).length) {
    socials.set(base.href, { platform: "contact_form", url: base.href });
  }
  const contacts: ExtractedContacts = { phones: [...phones], emails: [...emails], socials: [...socials.values()], subpages: [...subpages] };
  return { contacts, addresses: [...addresses.values()], summary, text: clean(body) };
}

export function extractContacts(html: string, baseUrl: string): ExtractedContacts {
  return inspectSitePage(html, baseUrl).contacts;
}
