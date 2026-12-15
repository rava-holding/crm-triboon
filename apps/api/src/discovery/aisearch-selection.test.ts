import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppDeps } from "../context";
import { chatJsonDetailed } from "../ai/llm";
import { buildNeed } from "../scoring/need";
import { safeFetch } from "../lib/safe-fetch";
import { searchWithAiModel } from "./aisearch";

vi.mock("../ai/llm", async (orig) => ({
  ...await orig<typeof import("../ai/llm")>(),
  aiConfig: async () => null,
  chatJsonDetailed: vi.fn(),
}));
vi.mock("../lib/safe-fetch", async (orig) => ({ ...await orig<typeof import("../lib/safe-fetch")>(), safeFetch: vi.fn() }));
vi.mock("../routes/settings", async (orig) => ({ ...await orig<typeof import("../routes/settings")>(), readSetting: async () => false }));

const deps = {} as AppDeps;
const need = buildNeed("میز اداری", null, [], null, false);
const response = {
  reply: { shops: [{ domain: "fresh.ir" }] },
  citations: [{ url: "https://fresh.ir/" }],
  usage: { model: "test", promptTokens: 10, completionTokens: 5, costUsd: 0, ms: 1 },
};
const chat = vi.mocked(chatJsonDetailed);
const phrases = Array.from({ length: 8 }, (_, i) => "عبارت " + i);

describe("AI source selection", () => {
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("excludes all previous sites before applying the cap, even outside the prompt", async () => {
    const knownDomains = Array.from({ length: 210 }, (_, i) => `old${i}.ir`);
    chat.mockResolvedValue({ ...response, reply: { shops: [null,
      ...knownDomains.slice(-10).map((name) => ({ domain: "https://www." + name + "/" })),
      { domain: "fresh.ir" },
    ] } });
    const onPhrase = vi.fn();
    const results = await searchWithAiModel(deps, "test", need, ["میز", " میز "], 1, vi.fn(), { resultTarget: 1, knownDomains, onPhrase });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(JSON.parse(chat.mock.calls[0][3]).alreadyKnownDomains).toHaveLength(200);
    expect(onPhrase).toHaveBeenCalledExactlyOnceWith("میز");
    expect(safeFetch).not.toHaveBeenCalled();
    expect(results.map((shop) => shop.domain)).toEqual(["fresh.ir"]);
  });

  it("keeps finished phrases when a later phrase is aborted", async () => {
    const ctrl = new AbortController();
    let calls = 0;
    chat.mockImplementation(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve(response);
      return new Promise(() => {});
    });
    const pending = searchWithAiModel(deps, "test", need, ["اول", "دوم"], 1, vi.fn(), { signal: ctrl.signal });
    await vi.waitFor(() => expect(calls).toBe(2));
    ctrl.abort(new Error("source-deadline"));
    await expect(pending).resolves.toEqual([expect.objectContaining({ domain: "fresh.ir" })]);
  });

  it("does not start any phrase when cancelled", async () => {
    const signal = AbortSignal.abort(new Error("cancelled"));
    await expect(searchWithAiModel(deps, "test", need, phrases, 1, vi.fn(), { signal })).rejects.toThrow("cancelled");
    expect(chat).not.toHaveBeenCalled();
  });

  it("finishes later waves even after the former 45s and 90s cutoffs", async () => {
    vi.useFakeTimers();
    chat.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(response), 61_000)));
    const search = searchWithAiModel(deps, "test", need, phrases, 1, vi.fn());
    await vi.advanceTimersByTimeAsync(123_000);
    expect((await search)[0]?.queries?.length).toBe(phrases.length);
    expect(chat).toHaveBeenCalledTimes(phrases.length);
  });

  it("keeps other results when one request stalls indefinitely", async () => {
    vi.useFakeTimers();
    chat.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue(response);
    const search = searchWithAiModel(deps, "test", need, phrases, 1, vi.fn());
    await vi.advanceTimersByTimeAsync(211_000);
    expect((await search)[0]?.queries?.length).toBe(phrases.length - 1);
  });

  it("retains completed work and does not issue queued requests after the time limit", async () => {
    vi.useFakeTimers();
    vi.stubEnv("DISCOVERY_AI_BUDGET_MS", "500");
    chat.mockResolvedValueOnce(response).mockImplementation(() => new Promise(() => {}));
    const search = searchWithAiModel(deps, "test", need, phrases, 1, vi.fn());
    await vi.advanceTimersByTimeAsync(501);
    expect((await search).map((shop) => shop.domain)).toEqual(["fresh.ir"]);
    expect(chat).toHaveBeenCalledTimes(5);
  });
});
