import {
  DEFAULT_SEO_TOOL_REGISTRY,
  parseSeoToolRegistry,
  type SeoToolRegistryState,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";

export async function loadSeoToolRegistry(deps: AppDeps): Promise<SeoToolRegistryState> {
  const raw = await readSetting(deps.db, "seo.toolRegistry");
  if (typeof raw === "string" && raw.trim()) {
    try {
      return parseSeoToolRegistry(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_SEO_TOOL_REGISTRY, tools: { ...DEFAULT_SEO_TOOL_REGISTRY.tools } };
    }
  }
  return { ...DEFAULT_SEO_TOOL_REGISTRY, tools: { ...DEFAULT_SEO_TOOL_REGISTRY.tools } };
}