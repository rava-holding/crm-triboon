import { describe, expect, it } from "vitest";
import { requestChoices } from "./normalize";

describe("requestChoices ambiguity hints", () => {
  it("expands vague product titles", () => {
    expect(requestChoices("مبلمان").length).toBeGreaterThan(0);
    expect(requestChoices("اکانت").some((x) => x.includes("هوش مصنوعی"))).toBe(true);
    expect(requestChoices("خرید مبلمان").length).toBeGreaterThan(0);
  });
});