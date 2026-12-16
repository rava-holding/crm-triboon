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
