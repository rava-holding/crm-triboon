import { describe, expect, it } from "vitest";
import { OverridesSchema } from "./schema";

describe("OverridesSchema", () => {
  it("allows smart discovery analysis mode", () => {
    const parsed = OverridesSchema.safeParse({ discoveryRun: { analysisMode: "smart" }, maxResults: 10 });
    expect(parsed.success).toBe(true);
  });
});