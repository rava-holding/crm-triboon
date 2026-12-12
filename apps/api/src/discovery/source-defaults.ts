import { userExplicitlyDisabledAiSearch, userExplicitlyDisabledGoogle, userExplicitlySetGoogle, type ScoringConfig, type ScoringOverrides } from "@triboon/shared";
import type { AppDeps } from "../context";
import { sourcesAvailable, usableSources } from "./availability";

/**
 * پیش از snapshot/برآورد: Serper/Google را منبع اصلی می‌کند مگر کاربر صریحاً خاموش کرده باشد.
 * snapshot اجراهای قبلی و continueFromJob دست‌نخورده می‌ماند.
 */
export async function applyDiscoverySourceDefaults(
  deps: AppDeps,
  cfg: ScoringConfig,
  overrides?: ScoringOverrides | null,
): Promise<ScoringConfig> {
  const avail = await sourcesAvailable(deps);
  let sources = { ...cfg.sources };
  if (userExplicitlyDisabledGoogle(overrides)) {
    sources = { ...sources, google: false };
  } else if (avail.google && !userExplicitlySetGoogle(overrides)) {
    sources = { ...sources, google: true };
  }
  if (userExplicitlyDisabledAiSearch(overrides)) {
    sources = { ...sources, ai: false, aiModels: [] };
  } else if (!avail.ai && sources.ai) {
    sources = { ...sources, ai: false, aiModels: [] };
  }
  let out: ScoringConfig = sources === cfg.sources ? cfg : { ...cfg, sources };
  if (usableSources(out, avail).length === 0 && avail.torob) {
    out = { ...out, sources: { ...out.sources, torob: true } };
  }
  return out;
}