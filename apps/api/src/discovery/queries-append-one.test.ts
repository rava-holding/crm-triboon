import { describe, expect, it, vi } from "vitest";
import type { AppDeps } from "../context";

const { chatJsonDetailed } = vi.hoisted(() => ({ chatJsonDetailed: vi.fn() }));

vi.mock("../ai/llm", () => ({
  aiConfig: vi.fn(async () => ({ model: "test/m" })),
  chatJsonDetailed,
  queryModelOverride: vi.fn(async () => undefined),
}));

import { mergeAppendOneQueries, suggestQueries } from "./queries";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async () => false),
}));

vi.mock("./need-strategy", async (importOriginal) => {
  const o = await importOriginal<typeof import("./need-strategy")>();
  return { ...o };
});

const r = { title: "روغن", product: null, category: null, description: null, searchQueries: ["خرید روغن"] };

describe("mergeAppendOneQueries", () => {
  it("accepts phrase that is near-dup strict but not exact", () => {
    const existing = ["چراغ گرد"];
    const { added } = mergeAppendOneQueries(existing, ["چراغ گرد سازمانی"]);
    expect(added.length).toBe(1);
  });
});

describe("append_one", () => {
  it("does not append fallback phrase when AI is not configured", async () => {
    const { aiConfig } = await import("../ai/llm");
    vi.mocked(aiConfig).mockResolvedValueOnce(null);
    const deps = { db: {} } as AppDeps;
    const need = { title: "روغن", description: null, groups: [["روغن"]], products: [], category: null, categoryExplicit: false, kind: "goods", purposeKey: null, searchQueries: ["خرید روغن"], brief: [], referenceLinks: [] };
    const plan = await suggestQueries(deps, 1, r, { mode: "append_one", existing: ["خرید روغن"], need: need as never });
    expect(plan.queries).toEqual(["خرید روغن"]);
    expect(plan.added).toEqual([]);
    expect(plan.reason).toMatch(/پیکربندی|هوش مصنوعی/);
  });

  it("retries when first AI phrase is duplicate of existing", async () => {
    chatJsonDetailed.mockReset();
    chatJsonDetailed
      .mockResolvedValueOnce({ reply: { queries: ["خرید روغن"] }, usage: { model: "m", costUsd: 0, recordId: 1 } })
      .mockResolvedValueOnce({ reply: { queries: ["واردکننده روغن خوراکی"] }, usage: { model: "m", costUsd: 0, recordId: 2 } });
    const deps = { db: {} } as AppDeps;
    const need = { title: "روغن", description: null, groups: [["روغن"]], products: [], category: null, categoryExplicit: false, kind: "goods", purposeKey: null, searchQueries: ["خرید روغن"], brief: [], referenceLinks: [] };
    const plan = await suggestQueries(deps, 1, r, { mode: "append_one", existing: ["خرید روغن"], need: need as never, nonce: "test-nonce" });
    expect(chatJsonDetailed).toHaveBeenCalledTimes(2);
    expect(plan.added).toEqual(["واردکننده روغن خوراکی"]);
  });
});