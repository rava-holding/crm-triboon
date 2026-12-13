import { describe, expect, it } from "vitest";
import { seoToolById } from "@triboon/shared";
import { deriveToolConnection, deriveToolReadiness } from "./hub";

describe("SEO hub tool status", () => {
  const opr = seoToolById("open_pagerank")!;

  it("connection is needs_key without secret", () => {
    expect(deriveToolConnection(opr, false, undefined)).toBe("needs_key");
  });

  it("readiness needs successful test even when key exists", () => {
    expect(deriveToolReadiness(opr, "untested", null)).toBe("not_ready");
    expect(deriveToolReadiness(opr, "ok", "2026-01-01T00:00:00.000Z")).toBe("ready");
  });

  it("disabled tool does not flip connection to disabled", () => {
    const internal = seoToolById("triboon_onpage")!;
    expect(deriveToolConnection(internal, true, undefined)).toBe("untested");
  });
});