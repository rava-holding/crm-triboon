import { describe, expect, it, vi } from "vitest";
import type { AppDeps } from "../context";

vi.mock("./phrase-pool.js", () => ({
  appendOneFromPool: vi.fn(async (_d, _id, _r, existing: string[]) => ({
    queries: existing,
    dimensions: [],
    specific: true,
    reason: "ساخت عبارت با AI الان انجام نشد؛ دوباره تلاش کنید یا دستی بنویسید.",
    reasonDetail: "pool_empty_after_batch",
    source: "rule",
    added: [] as string[],
  })),
}));

import { suggestQueries } from "./queries";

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