import * as cheerio from "cheerio";

export function cheerioPageTitle(html: string): string | null {
  const $ = cheerio.load(html);
  const t = $("title").first().text().trim();
  return t || null;
}

export function cheerioMetaDescription(html: string): string | null {
  const $ = cheerio.load(html);
  const d = $('meta[name="description"]').attr("content")?.trim();
  return d || null;
}