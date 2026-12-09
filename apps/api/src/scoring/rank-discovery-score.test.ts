import { describe, expect, it, vi, beforeEach } from "vitest";
import { DISCOVERY_SCORE_TIMEOUT_MS, resolveDiscoveryScoreModel } from "./rank";
import type { AppDeps } from "../context";

vi.mock("../ai/llm", () => ({
  aiConfig: vi.fn(async () => ({ model: "openrouter/main", fallbackModel: "haiku", key: "k", baseUrl: "http://x", capUsd: 1, provider: undefined })),
  queryModelOverride: vi.fn(async () => "anthropic/claude-3-haiku"),
  chatJsonDetailed: vi.fn(),
}));

vi.mock("../ai/providers", () => ({
  activeProvider: vi.fn(async () => ({
    id: 1,
    name: "Star",
    models: { main: "gpt-star", light: "gpt-light" },
    baseUrl: "http://p",
    key: "k",
    webSearch: "tools",
    balancePath: null,
    usdPerMillion: 1,
    reasoningEffort: null,
  })),
  providerModel: (p: { models: Record<string, string> }, role: string) => p.models[role] ?? p.models.main,
}));

import { aiConfig } from "../ai/llm";

describe("resolveDiscoveryScoreModel", () => {
  const deps = { db: {} } as AppDeps;

  beforeEach(() => {
    vi.mocked(aiConfig).mockResolvedValue({
      model: "openrouter/main",
      fallbackModel: "haiku",
      key: "k",
      baseUrl: "http://x",
      capUsd: 1,
      provider: {
        id: 1,
        name: "Star",
        models: { main: "gpt-star" },
        baseUrl: "http://p",
        key: "k",
        webSearch: "tools",
        balancePath: null,
        usdPerMillion: 1,
        reasoningEffort: null,
      },
    });
  });

  it("uses provider main model, not query override", async () => {
    expect(await resolveDiscoveryScoreModel(deps, "anthropic/claude-3-haiku")).toBe("gpt-star");
  });

  it("default score timeout is 20s", () => {
    expect(DISCOVERY_SCORE_TIMEOUT_MS()).toBe(20_000);
  });
});