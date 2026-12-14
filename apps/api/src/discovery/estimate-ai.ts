import { chatJsonDetailed } from "../ai/llm";
import type { AppDeps } from "../context";
import type { DiscoveryCostManifest } from "./estimate-manifest";

const SYSTEM = `You estimate USD cost for one Triboon supplier-discovery job before it runs.
Input is a JSON manifest: analysis mode, max results, search credits (Serper), and AI work depth (insights, multi-page SEO, enrich, etc.).
Rules:
- usdTypical is the expected total (AI models + paid web search).
- aiUsd + searchUsd should approximate usdTypical.
- Search credits include a full retry reserve in serper. Exclude retry credits from usdTypical and searchUsd. Use the reserve only for the high estimate.
- Do not invent fees when no tariff is available.
- For the SAME job, faster/shallower modes must cost LESS than deeper modes (fast < standard < professional).
- Prefer manifest formulaUsdByMode as anchors; usdTypical for a mode MUST be >= formulaUsdByMode[that mode] and professional > standard > fast.
- summaryFa: at most 2 short Persian sentences for the user (no English in summaryFa).
Respond with JSON only:
{"usdTypical":number,"usdMin":number,"usdMax":number,"aiUsd":number,"searchUsd":number,"summaryFa":string}`;

export type AiDiscoveryEstimate = {
  usdTypical: number;
  usdMin: number;
  usdMax: number;
  aiUsd: number;
  searchUsd: number;
  summaryFa: string;
};

const round = (n: number) => Math.round(n * 1e4) / 1e4;

function parseAiEstimate(reply: unknown): AiDiscoveryEstimate | null {
  if (!reply || typeof reply !== "object") return null;
  const o = reply as Record<string, unknown>;
  const usdTypical = Number(o.usdTypical);
  const usdMin = Number(o.usdMin);
  const usdMax = Number(o.usdMax);
  const aiUsd = Number(o.aiUsd);
  const searchUsd = Number(o.searchUsd);
  const summaryFa = typeof o.summaryFa === "string" ? o.summaryFa.trim() : "";
  if (![usdTypical, usdMin, usdMax, aiUsd, searchUsd].every((x) => Number.isFinite(x) && x >= 0)) return null;
  if (!summaryFa) return null;
  return {
    usdTypical: round(usdTypical),
    usdMin: round(Math.min(usdMin, usdTypical)),
    usdMax: round(Math.max(usdMax, usdTypical)),
    aiUsd: round(aiUsd),
    searchUsd: round(searchUsd),
    summaryFa: summaryFa.slice(0, 400),
  };
}

export async function estimateDiscoveryWithAi(
  deps: AppDeps,
  manifest: DiscoveryCostManifest,
): Promise<AiDiscoveryEstimate | null> {
  try {
    const { reply } = await chatJsonDetailed(deps, "discovery_estimate", SYSTEM, JSON.stringify(manifest), {
      maxCompletionTokens: 520,
    });
    return parseAiEstimate(reply);
  } catch {
    return null;
  }
}