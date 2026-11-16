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

import { suggestAmounts as _suggest, fmtAmountWords as _words } from "./format";
import { expect as _expect, it as _it } from "vitest";
_it("suggestAmounts follows Divar: trailing zeros ignored, scaled by powers of ten", () => {
  _expect(_suggest(10)).toEqual([1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11]);
  _expect(_suggest(1_500_000)).toEqual(_suggest(15));
  _expect(_suggest(12)).toEqual([1.2e3, 1.2e4, 1.2e5, 1.2e6, 1.2e7, 1.2e8, 1.2e9, 1.2e10, 1.2e11]);
  _expect(_suggest(5).at(-1)).toBe(5e10);
  _expect(_suggest(0)).toEqual([]);
});
_it("fmtAmountWords keeps decimals", () => {
  _expect(_words(1_200_000)).toBe("۱٫۲ میلیون تومان");
  _expect(_words(25_000)).toBe("۲۵ هزار تومان");
  _expect(_words(3_000_000_000)).toBe("۳ میلیارد تومان");
});
