import { describe, expect, it } from "vitest";
import { squashKey } from "@triboon/shared";
import { cleanCategoryName } from "./category-resolve";

describe("cleanCategoryName", () => {
  it("rejects long numeric specs", () => {
    expect(cleanCategoryName("داکت 36000")).toBeNull();
    expect(cleanCategoryName("لوازم صوتی")).toBe("لوازم صوتی");
  });
});

describe("squashKey synonym groups (static)", () => {
  it("normalizes spelling variants", () => {
    expect(squashKey("نوشت افزار")).toBe(squashKey("نوشت‌افزار"));
  });
});