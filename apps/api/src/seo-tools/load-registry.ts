import {
  DEFAULT_SEO_TOOL_REGISTRY,
  parseSeoToolRegistry,
  type SeoToolRegistryState,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";

function registryFromSettingValue(raw: unknown): SeoToolRegistryState | null {
  if (typeof raw === "string" && raw.trim()) {
    try {
      return parseSeoToolRegistry(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return parseSeoToolRegistry(raw);
  }
  return null;
}

export async function loadSeoToolRegistry(deps: AppDeps): Promise<SeoToolRegistryState> {
  const raw = await readSetting(deps.db, "seo.toolRegistry");
  const parsed = registryFromSettingValue(raw);
  if (parsed) return parsed;
  return { ...DEFAULT_SEO_TOOL_REGISTRY, tools: { ...DEFAULT_SEO_TOOL_REGISTRY.tools } };
}

export { registryFromSettingValue };