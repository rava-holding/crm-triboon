import { describe, expect, it } from "vitest";
import { buildDataSources, assessSupplierEvidence, evidenceStrength, sortByWeakEvidence } from "./supplier-evidence";
import type { RawCandidate } from "../scoring/rank";
import { buildNeed } from "../scoring/need";

const need = buildNeed("خرید کیبورد سازمانی", null, [{ id: 1, name: "کیبورد", keywords: ["keyboard"] }], null, false, [], ["کیبورد مکانیکال"]);

const weak: RawCandidate = { name: "shop.ir", domain: "shop.ir", sources: ["ai"], rank: 0, evidence: [] };
const strong: RawCandidate = { name: "kb.ir", domain: "kb.ir", sources: ["ai"], rank: 0, evidence: ["فروش کیبورد مکانیکال"], siteText: "تماس با ما: ۰۲۱ — کیبورد اداری و مکانیکال" };

describe("supplier evidence (phase 3)", () => {
  it("weak candidates sort before strong for enrich priority", () => {
    const sorted = sortByWeakEvidence([strong, weak], (r) => r);
    expect(sorted[0].domain).toBe("shop.ir");
  });

  it("evidence strength reflects snippets and site text", () => {
    expect(evidenceStrength(weak)).toBeLessThan(evidenceStrength(strong));
  });

  it("labels separate web, site, and AI sources", () => {
    const facts = { name: "kb.ir", domain: "kb.ir" };
    const labels = buildDataSources({ ...strong, external: { x: { value: 0.8 } } }, facts);
    expect(labels.find((l) => l.id === "web_snippet")?.present).toBe(true);
    expect(labels.find((l) => l.id === "site_fetched")?.present).toBe(true);
    expect(labels.find((l) => l.id === "ai_scoring")?.present).toBe(true);
  });

  it("assessment marks keyword fit without rejecting missing site", () => {
    const r = assessSupplierEvidence(strong, { name: strong.name, domain: strong.domain, textMatch: 0.6 }, need);
    expect(r.hardReject).toBeFalsy();
    expect(r.status).toBe("strong");
    expect(r.documentedNotes.some((n) => n.includes("شاهد"))).toBe(true);
  });

  it("missing site does not hard-reject", () => {
    const r = assessSupplierEvidence(weak, { name: weak.name, domain: weak.domain, textMatch: 0.1 }, need);
    expect(r.hardReject).toBeFalsy();
    expect(r.status).toBe("needs_review");
    expect(r.documentedNotes.some((n) => n.includes("رد نمی‌شود"))).toBe(true);
    expect(r.inferredNotes.length).toBeGreaterThan(0);
  });

  it("marketplace hard-rejects only", () => {
    const r = assessSupplierEvidence({ ...weak, domain: "digikala.com" }, { name: "دیجی‌کالا", domain: "digikala.com" }, need);
    expect(r.hardReject).toBe(true);
  });

  it("aggregator directories hard-reject", () => {
    const r = assessSupplierEvidence({ ...weak, domain: "avval.ir" }, { name: "اول", domain: "avval.ir" }, need);
    expect(r.hardReject).toBe(true);
  });

  it("snappfood marketplace hard-rejects", () => {
    const r = assessSupplierEvidence({ ...weak, domain: "snappfood.ir" }, { name: "اسنپ‌فود", domain: "snappfood.ir" }, need);
    expect(r.hardReject).toBe(true);
  });
});