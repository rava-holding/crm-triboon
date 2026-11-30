import { describe, expect, it } from "vitest";
import { evidenceForDomain, normalizeCitations } from "./citations";

describe("normalizeCitations", () => {
  it("drops broken entries and keeps valid urls", () => {
    const out = normalizeCitations([
      { url: "https://shop.ir/a" },
      { url: "" } as { url: string },
      { url: "not-a-url" },
      undefined as unknown as { url: string },
      { url: "https://shop.ir/b", title: "b" },
    ]);
    expect(out.map((c) => c.url).sort()).toEqual(["https://shop.ir/a", "https://shop.ir/b"]);
  });

  it("builds evidence without throwing when citations are empty", () => {
    expect(evidenceForDomain([], "shop.ir", "دلیل")).toBe("دلیل");
    const ev = evidenceForDomain(normalizeCitations([{ url: "https://shop.ir/x", title: "صفحه" }]), "shop.ir", "دلیل");
    expect(ev).toContain("https://shop.ir/x");
    expect(ev).toContain("صفحه");
  });

  it("handles partial annotation objects (job 55 class)", () => {
    expect(normalizeCitations([{ url: "https://shop.ir" }, {} as { url: string }, { url: "https://shop.ir", title: undefined }])).toHaveLength(1);
    expect(() => evidenceForDomain(normalizeCitations([{ url: "https://shop.ir/x" }]), "shop.ir", "دلیل")).not.toThrow();
  });
});