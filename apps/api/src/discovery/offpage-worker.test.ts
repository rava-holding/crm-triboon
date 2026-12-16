import { mergeCandidateFactsAfterEnrichment } from "./candidate-enrichment/facts-merge";
import { it, expect } from "vitest";
import { hasExternalSeoReport } from "@triboon/shared";
import { publicationKey } from "../scoring/seo";
import { mergeReport } from "./offpage-worker";

it("keeps historical evidence separate when refreshing and distinguishes failed scans from zero", () => {
  const old = { referringHosts:1, reportageHosts:1, samples:[{host:"news.ir", url:"https://news.ir/1",type:"reportage" as const}] };
  const failed = mergeReport(old, undefined, {status:"failed",deep:true});
  expect(failed.samples).toEqual(old.samples);
  expect(hasExternalSeoReport(failed)).toBe(false);
  const empty = mergeReport(failed, {reportageHosts:0,referringHosts:0,samples:[]}, {status:"done",deep:true});
  expect(empty.previousSamples).toEqual(old.samples);
  expect(hasExternalSeoReport(empty)).toBe(true);
  expect(hasExternalSeoReport({...empty, scan:{ status:"partial", deep:true }})).toBe(false);
});
it("deduplicates campaigns without collapsing two publications by a publisher", () => {
  expect(publicationKey("https://news.ir/1?utm_source=x&srsltid=abc#foo")).toBe("https://news.ir/1");
  expect(publicationKey("https://news.ir/?p=1")).not.toBe(publicationKey("https://news.ir/?p=2"));
});

it("protects new publication evidence from a stale on-page report", () => {
  const merged = mergeCandidateFactsAfterEnrichment(
    {seo:{scan:{status:"done"},reportageHosts:3}},
    {seo:{scan:{status:"queued"},opr:4}},true);
  expect(merged.seo).toMatchObject({scan:{status:"done"},reportageHosts:3,opr:4});
});

import { compareDiscoveryByRunRank, defaultScoringConfig, makeCriterion, scoreCandidate } from "@triboon/shared";
import { scoreOffpage } from "./offpage-score";

it("moves a late 78 above 70 only when offpage is weighted and finished", () => {
  const criteria = [makeCriterion("seo_activity", { weight: 100 })];
  const cfg = { ...defaultScoringConfig(), criteria, requireProductMatch: false };
  const facts = { name:"نمونه", domain:"shop.ir", seo: { referringHosts:5, reportageHosts:1, opr:6.5,
    scan: { status:"queued" as const, deep:false } } };
  expect(scoreCandidate(cfg, facts).breakdown[0].skipped).toBe(true);
  expect(scoreOffpage(facts,cfg)).toBeUndefined();
  const ready = {...facts, seo:{...facts.seo,scan:{status:"done" as const,deep:false}}};
  const score = scoreOffpage(ready,cfg)!.score;
  expect(score).toBe(78);
  expect(compareDiscoveryByRunRank({kind:"web",score}, {kind:"web",score:70},"need_match")).toBeLessThan(0);
  expect(scoreOffpage(ready, {...cfg,criteria:[{...criteria[0],enabled:false}]})).toBeUndefined();
});
