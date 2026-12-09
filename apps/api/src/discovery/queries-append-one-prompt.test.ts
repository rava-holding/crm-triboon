import { describe, expect, it, vi, beforeEach } from "vitest";
import type { AppDeps } from "../context";

const { chatJsonDetailed } = vi.hoisted(() => ({ chatJsonDetailed: vi.fn() }));

vi.mock("../ai/llm", () => ({
  aiConfig: vi.fn(async () => ({ model: "gpt-6-luna", fallbackModel: "", key: "k", baseUrl: "http://x", capUsd: 1 })),
  queryModelOverride: vi.fn(async () => undefined),
  chatJsonDetailed,
}));

import { suggestQueries } from "./queries";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async () => false),
}));

const r = { title: "مک بوک", product: null, category: null, description: null, searchQueries: ["مک بوک"] };
const need = {
  title: "مک بوک", description: null, groups: [["مک بوک"]], products: [{ name: "مک بوک", keywords: [] }],
  category: null, categoryExplicit: false, kind: "goods" as const, purposeKey: null, searchQueries: ["مک بوک"], brief: [], referenceLinks: [], attachmentCount: 0,
  quantity: null, estimatedValueRial: null, dueDate: null, purposeLabel: null,
};

describe("append_one light path", () => {
  beforeEach(() => {
    chatJsonDetailed.mockReset();
    chatJsonDetailed.mockResolvedValue({
      reply: { queries: ["واردکننده مک‌بوک"], specific: true },
      usage: { model: "gpt-6-luna", promptTokens: 120, completionTokens: 24, costUsd: 0, ms: 400 },
      citations: [],
    });
  });

  it("uses compact system prompt and maxCompletionTokens", async () => {
    const deps = { db: {} } as AppDeps;
    await suggestQueries(deps, 263, r, { mode: "append_one", existing: ["مک بوک"], need: need as never });
    expect(chatJsonDetailed).toHaveBeenCalledOnce();
    const [,, system, user, opts] = chatJsonDetailed.mock.calls[0]!;
    expect(system.length).toBeLessThan(900);
    expect(system).toMatch(/Exactly one phrase/);
    expect(system).not.toMatch(/TARGET_COUNT/);
    const parsed = JSON.parse(user) as { existingQueries: string[]; title: string };
    expect(parsed.existingQueries).toEqual(["مک بوک"]);
    expect(parsed.title).toBe("مک بوک");
    expect(parsed).not.toHaveProperty("essentials");
    expect(opts.maxCompletionTokens).toBe(96);
    expect(opts.timeoutMs).toBe(18_000);
  });
});