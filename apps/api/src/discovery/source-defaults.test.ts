import { describe, expect, it, vi } from "vitest";
import { defaultScoringConfig } from "@triboon/shared";
import { applyDiscoverySourceDefaults } from "./source-defaults";

const deps = {
  db: {} as never,
  secretKey: Buffer.alloc(32),
  secureCookies: false,
};

describe("applyDiscoverySourceDefaults", () => {
  it("enables google when Serper is available and user did not opt out", async () => {
    const avail = { torob: true, emalls: false, google: true, web: false, custom: false, ai: true };
    const mod = await import("./availability");
    const spy = vi.spyOn(mod, "sourcesAvailable").mockResolvedValue(avail);
    const cfg = { ...defaultScoringConfig(), sources: { ...defaultScoringConfig().sources, google: false } };
    const out = await applyDiscoverySourceDefaults(deps, cfg, {});
    expect(out.sources.google).toBe(true);
    spy.mockRestore();
  });

  it("does not treat legacy profile google:false as user opt-out", async () => {
    const mod = await import("./availability");
    const spy = vi.spyOn(mod, "sourcesAvailable").mockResolvedValue({ torob: true, emalls: false, google: true, web: false, custom: false, ai: true });
    const legacyProfile = { ...defaultScoringConfig(), sources: { ...defaultScoringConfig().sources, google: false } };
    const out = await applyDiscoverySourceDefaults(deps, legacyProfile, {});
    expect(out.sources.google).toBe(true);
    spy.mockRestore();
  });

  it("respects explicit google:false in overrides", async () => {
    const mod = await import("./availability");
    const spy = vi.spyOn(mod, "sourcesAvailable").mockResolvedValue({ torob: true, emalls: false, google: true, web: false, custom: false, ai: true });
    const cfg = defaultScoringConfig();
    const out = await applyDiscoverySourceDefaults(deps, cfg, { sources: { google: false } });
    expect(out.sources.google).toBe(false);
    spy.mockRestore();
  });

  it("falls back to torob when profile sources are on but none are available", async () => {
    const mod = await import("./availability");
    const spy = vi.spyOn(mod, "sourcesAvailable").mockResolvedValue({ torob: true, emalls: false, google: false, web: false, custom: false, ai: false });
    const cfg = {
      ...defaultScoringConfig(),
      sources: { ...defaultScoringConfig().sources, torob: false, google: true, ai: true, aiModels: ["x/m"] },
    };
    const out = await applyDiscoverySourceDefaults(deps, cfg, {});
    expect(out.sources.torob).toBe(true);
    expect(out.sources.ai).toBe(false);
    spy.mockRestore();
  });
});