import { describe, expect, it } from "vitest";
import { squashKey } from "@triboon/shared";
import { cleanQueries, type RequestForQuery } from "./queries";
import { maybeExpandSavedBuyQueries } from "./expand-queries";
import { augmentQueriesForProfile, inferNeedSearchProfile } from "./need-strategy";

const req: RequestForQuery = {
  title: "کیبورد سازمانی",
  product: "کیبورد",
  category: null,
  description: "سازمانی",
  searchQueries: ["خرید کیبورد"],
};

/** همان ترتیب runner وقتی هر سه پرچم روشن‌اند */
function pipeline(saved: string[], r: RequestForQuery, flags: { expand: boolean; needAware: boolean }) {
  let queries = r.searchQueries.length ? cleanQueries(saved) : cleanQueries(saved);
  if (flags.expand && r.searchQueries.length) {
    const expanded = maybeExpandSavedBuyQueries(cleanQueries(r.searchQueries), r);
    if (expanded.length > queries.length) queries = expanded;
  }
  if (flags.needAware) {
    const profile = inferNeedSearchProfile(r, r.purpose);
    queries = augmentQueriesForProfile(r, queries, profile);
  }
  return queries.slice(0, 8);
}

describe("query pipeline with flags", () => {
  it("preserves user phrase order when expand and needAware both on", () => {
    const q = pipeline(["خرید کیبورد"], req, { expand: true, needAware: true });
    expect(q[0]).toBe("خرید کیبورد");
    const keys = q.map(squashKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(q.length).toBeLessThanOrEqual(8);
  });

  it("with all flags off only saved queries are used", () => {
    const saved = ["کیبورد مکانیکال", "کیبورد اداری"];
    const q = pipeline(saved, { ...req, searchQueries: saved }, { expand: false, needAware: false });
    expect(q).toEqual(saved);
  });
});