import { describe, expect, it } from "vitest";
import { fmtAgo } from "./format";

describe("fmtAgo", () => {
  // ۱۴:۰۰ به وقت تهران
  const now = new Date("2026-10-27T10:30:00Z");
  const ago = (ms: number) => fmtAgo(new Date(now.getTime() - ms), now);
  it("describes past events without «overdue» wording", () => {
    expect(ago(20_000)).toBe("همین حالا");
    expect(ago(5 * 60_000)).toBe("۵ دقیقه پیش");
    expect(ago(3 * 3600_000)).toBe("۳ ساعت پیش");
    expect(ago(24 * 3600_000)).toBe("دیروز");
    expect(ago(4 * 86400_000)).toBe("۴ روز پیش");
    expect(ago(65 * 86400_000)).toBe("۲ ماه پیش");
    expect(ago(800 * 86400_000)).toBe("۲ سال پیش");
    for (const ms of [60_000, 3 * 3600_000, 4 * 86400_000]) expect(ago(ms)).not.toContain("عقب");
  });
  it("uses the Tehran calendar day: late last night is «yesterday», not hours ago", () => {
    // ۲۳:۳۰ دیشب تهران = ۲۰:۰۰Z روز قبل؛ ۱۴ ساعت و نیم پیش ولی روز تقویمی دیروز
    expect(fmtAgo(new Date("2026-10-26T20:00:00Z"), now)).toBe("دیروز");
  });
  it("accepts ISO strings and empty values", () => {
    expect(fmtAgo("2026-10-27T10:00:00Z", now)).toBe("۳۰ دقیقه پیش");
    expect(fmtAgo(null, now)).toBeNull();
    // تاریخ بدون ساعت فقط با روز سنجیده می‌شود
    expect(fmtAgo("2026-10-27", now)).toBe("امروز");
    expect(fmtAgo("2026-10-25", now)).toBe("۲ روز پیش");
    expect(fmtAgo("not a date", now)).toBeNull();
  });
});

import { suggestAmounts as _suggest } from "./format";
import { expect as _expect, it as _it } from "vitest";
_it("suggestAmounts scales the typed number like Divar", () => {
  _expect(_suggest(10)).toEqual([1e6, 1e7, 1e8, 1e9, 1e10, 1e11]);
  _expect(_suggest(5)).toEqual([5e6, 5e7, 5e8, 5e9, 5e10]);
  _expect(_suggest(0)).toEqual([]);
  _expect(_suggest(2_000_000_000_000)).toEqual([]);
});
