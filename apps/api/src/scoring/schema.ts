import { z } from "zod";
import { CRITERION_MODES, KEYWORD_SCOPES } from "@triboon/shared";

/** تغییرات «فقط برای این اجرا» روی پروفایل امتیازدهی. */
export const OverridesSchema = z.object({
  weights: z.record(z.string(), z.number().min(0).max(100)).optional(),
  disable: z.array(z.string().max(60)).max(40).optional(),
  extraKeywords: z.array(z.object({
    word: z.string().trim().min(1).max(60), weight: z.number().min(0).max(100).optional(),
    mode: z.enum(CRITERION_MODES).optional(), scopes: z.array(z.enum(KEYWORD_SCOPES)).optional(),
  })).max(20).optional(),
  extraQueries: z.array(z.string().trim().min(2).max(120)).max(10).optional(),
  sources: z.object({ torob: z.boolean(), emalls: z.boolean(), google: z.boolean(), web: z.boolean(), custom: z.boolean(), ai: z.boolean(), aiModels: z.array(z.string().trim().min(3).max(100)).max(5), products: z.number().int().min(1).max(20), shopsPerProduct: z.number().int().min(1).max(40), webResults: z.number().int().min(5).max(30) }).partial().optional(),
  minScore: z.number().min(0).max(100).optional(),
  excludeDomains: z.array(z.string().max(100)).max(100).optional(),
  fetchSites: z.boolean().optional(),
  maxResults: z.number().int().min(1).max(200).optional(),
  discoveryRun: z.object({
    goal: z.enum(["balanced", "best_supplier", "sales_opportunity", "cooperation_history", "custom"]).optional(),
    goalLabel: z.string().max(80).optional(),
    rankBy: z.enum(["need_match", "sales_opportunity", "balanced"]).optional(),
    seoDiscoveryWeights: z.object({
      seoHealth: z.object({ internal: z.number(), technical: z.number(), external: z.number(), google: z.number() }),
      salesOpportunity: z.object({ advertising: z.number().min(0).optional(), needFit: z.number(), commercial: z.number(), tribuneServiceGap: z.number(), purchaseContext: z.number() }),
    }).optional(),
    disableSeoDiscovery: z.array(z.string().max(40)).max(20).optional(),
    analysisMode: z.enum(["fast", "standard", "professional", "smart"]).optional(),
    scoringEngineVersion: z.enum(["v3", "legacy"]).optional(),
  }).optional(),
});
