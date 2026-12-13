import { isToolEnabled, type SeoToolRegistryState } from "@triboon/shared";
import type { AppDeps } from "../context";
import { loadSeoToolRegistry } from "./load-registry";

export async function resolveRunSeoRegistry(deps: AppDeps, meta?: { seoToolRegistry?: SeoToolRegistryState } | null): Promise<SeoToolRegistryState> {
  if (meta?.seoToolRegistry) return meta.seoToolRegistry;
  return loadSeoToolRegistry(deps);
}

export function registryUsesCustomTools(r: SeoToolRegistryState): boolean {
  return r.customized === true;
}

export function shouldRunSerperLinkSearch(r: SeoToolRegistryState): boolean {
  if (!registryUsesCustomTools(r)) return true;
  return isToolEnabled(r, "serper_search");
}

export function shouldRunOpenPageRank(r: SeoToolRegistryState): boolean {
  if (!registryUsesCustomTools(r)) return true;
  return isToolEnabled(r, "open_pagerank");
}

export function shouldRunAhrefsDr(r: SeoToolRegistryState): boolean {
  return registryUsesCustomTools(r) && isToolEnabled(r, "ahrefs_dr");
}

export function shouldRunOpenPageScoreTool(r: SeoToolRegistryState): boolean {
  if (!registryUsesCustomTools(r)) return false;
  return isToolEnabled(r, "openpagescore");
}

export function shouldRunTechnicalCategory(r: SeoToolRegistryState): boolean {
  if (!registryUsesCustomTools(r)) return true;
  return r.categories.technical === true && isToolEnabled(r, "triboon_technical");
}

export function shouldRunOnPageCategory(r: SeoToolRegistryState): boolean {
  if (!registryUsesCustomTools(r)) return true;
  return r.categories.on_page === true && isToolEnabled(r, "triboon_onpage");
}

export function effectiveInsightsTop(r: SeoToolRegistryState, legacyTop: number): number {
  if (!registryUsesCustomTools(r)) return legacyTop;
  return Math.min(legacyTop > 0 ? legacyTop : r.analysisSiteCap, r.analysisSiteCap);
}