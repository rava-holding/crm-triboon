import { describe, expect, it } from "vitest";
import { fmtAgo, fmtFollowUp, fmtFollowUpCompact, followUpTone } from "./format";

describe("fmtFollowUp & followUpTone", () => {
  const now = new Date("2026-10-27T10:30:00Z"); // ۱۴:۰۰ تهران
  it("never prints «همین حالا» and stays consistent with overdue/today tone", () => {
    const justPast = new Date(now.getTime() - 20_000);
    expect(followUpTone(justPast, now)).toBe("overdue");
    expect(fmtFollowUp(justPast, now)).toBe("۱ دقیقه عقب‌افتاده");
    expect(fmtFollowUpCompact(justPast, now)).toBe("۱د");

    const oneMinPast = new Date(now.getTime() - 60_000);
    expect(followUpTone(oneMinPast, now)).toBe("overdue");
    expect(fmtFollowUp(oneMinPast, now)).toBe("۱ دقیقه عقب‌افتاده");

    const twoHoursPast = new Date(now.getTime() - 2 * 3600_000);
    expect(followUpTone(twoHoursPast, now)).toBe("overdue");
    expect(fmtFollowUp(twoHoursPast, now)).toBe("۲ ساعت عقب‌افتاده");
    expect(fmtFollowUpCompact(twoHoursPast, now)).toBe("۲س");

    const threeDaysPast = new Date(now.getTime() - 3 * 86_400_000);
    expect(followUpTone(threeDaysPast, now)).toBe("overdue");
    expect(fmtFollowUpCompact(threeDaysPast, now)).toBe("۳ر");

    const justFuture = new Date(now.getTime() + 20_000);
    expect(followUpTone(justFuture, now)).toBe("today");
    expect(fmtFollowUp(justFuture, now)).toBe("۱ دقیقهٔ دیگر");
    expect(fmtFollowUpCompact(justFuture, now)).toBe("۱د");

    const thirtyMinsFuture = new Date(now.getTime() + 30 * 60_000);
    expect(followUpTone(thirtyMinsFuture, now)).toBe("today");
    expect(fmtFollowUp(thirtyMinsFuture, now)).toBe("۳۰ دقیقهٔ دیگر");
    expect(fmtFollowUpCompact(thirtyMinsFuture, now)).toBe("۳۰د");

    const threeHoursFuture = new Date(now.getTime() + 3 * 3600_000);
    expect(followUpTone(threeHoursFuture, now)).toBe("today");
    expect(fmtFollowUpCompact(threeHoursFuture, now)).toBe("۱۷:۰۰");
  });

  it("handles midnight-crossing follow-ups (e.g. 23:43 + 1h = 00:43 tomorrow) as imminent today", () => {
    const lateNight = new Date("2026-12-13T20:13:00Z"); // ۲۳:۴۳ تهران
    const inOneHour = new Date(lateNight.getTime() + 60 * 60_000); // ۰۰:۴۳ فردا
    expect(followUpTone(inOneHour, lateNight)).toBe("today");
    expect(fmtFollowUp(inOneHour, lateNight)).toBe("۱ ساعت دیگر");
    expect(fmtFollowUpCompact(inOneHour, lateNight)).toBe("۱س");

    const inHalfHour = new Date(lateNight.getTime() + 30 * 60_000); // ۰۰:۱۳ فردا
    expect(followUpTone(inHalfHour, lateNight)).toBe("today");
    expect(fmtFollowUp(inHalfHour, lateNight)).toBe("۳۰ دقیقهٔ دیگر");
    expect(fmtFollowUpCompact(inHalfHour, lateNight)).toBe("۳۰د");
  });
});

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
_it("suggestAmounts reads the typed number as millions and scales by ten", () => {
  _expect(_suggest(100)).toEqual([1e8, 1e9, 1e10, 1e11]);
  _expect(_suggest(12)).toEqual([1.2e7, 1.2e8, 1.2e9, 1.2e10, 1.2e11]);
  _expect(_suggest(5).at(-1)).toBe(5e10);
  _expect(_suggest(0)).toEqual([]);
  _expect(_suggest(2_000_000)).toEqual([]);
});
_it("fmtAmountWords keeps decimals", () => {
  _expect(_words(1_200_000)).toBe("۱٫۲ میلیون تومان");
  _expect(_words(25_000)).toBe("۲۵ هزار تومان");
  _expect(_words(3_000_000_000)).toBe("۳ میلیارد تومان");
});
