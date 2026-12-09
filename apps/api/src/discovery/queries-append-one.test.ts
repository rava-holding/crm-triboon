import { describe, expect, it, vi } from "vitest";
import { suggestQueries } from "./queries";
import type { AppDeps } from "../context";

vi.mock("../ai/llm", () => ({
  aiConfig: vi.fn(async () => ({ model: "m", fallbackModel: "", key: "k", baseUrl: "http://x", capUsd: 1 })),
  queryModelOverride: vi.fn(async () => "haiku"),
  chatJsonDetailed: vi.fn(async () => { throw new Error("AI down"); }),
}));

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async () => false),
}));

vi.mock("./need-strategy", async (importOriginal) => {
  const o = await importOriginal<typeof import("./need-strategy")>();
  return { ...o };
});

const r = { title: "روغن", product: null, category: null, description: null, searchQueries: ["خرید روغن"] };

describe("append_one", () => {
  it("does not append fallback phrase on AI failure", async () => {
    const deps = { db: {} } as AppDeps;
    const need = { title: "روغن", description: null, groups: [["روغن"]], products: [], category: null, categoryExplicit: false, kind: "goods", purposeKey: null, searchQueries: ["خرید روغن"], brief: [], referenceLinks: [] };
    const plan = await suggestQueries(deps, 1, r, { mode: "append_one", existing: ["خرید روغن"], need: need as never });
    expect(plan.queries).toEqual(["خرید روغن"]);
    expect(plan.added).toEqual([]);
    expect(plan.reasonDetail).toBeTruthy();
    expect(plan.reason).not.toMatch(/اتصال|timeout/i);
  });
});