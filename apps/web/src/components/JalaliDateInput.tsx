import { useEffect, useState } from "react";
import {
  faNum, formatJalali, isoToJalali, isValidJalali, jalaliToIso, parseJalali, periodLabel, periodOfIso,
} from "@triboon/shared";

/** ورودی تاریخ شمسی (۱۴۰۵/۰۵/۱۲)؛ مقدار بیرونی ISO میلادی است و دورهٔ تسویه زیر فیلد نشان داده می‌شود. */
export function JalaliDateInput({ value, onChange, invalid, showPeriod = true }: { value: string; onChange: (iso: string) => void; invalid?: boolean; showPeriod?: boolean }) {
  const [text, setText] = useState(() => (value ? faNum(formatJalali(isoToJalali(value))) : ""));

  // وقتی مقدار از بیرون عوض شد (مثلاً «امروز»)، متن هم هماهنگ شود
  useEffect(() => {
    if (value && parseJalali(text) && jalaliToIso(parseJalali(text)!) === value) return;
    setText(value ? faNum(formatJalali(isoToJalali(value))) : "");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const parsed = parseJalali(text);
  const ok = !!parsed && isValidJalali(parsed);
  return (
    <div>
      <input
        value={text} dir="ltr" inputMode="numeric" placeholder="۱۴۰۵/۰۵/۱۲"
        onChange={(e) => {
          setText(e.target.value);
          const j = parseJalali(e.target.value);
          if (j && isValidJalali(j)) onChange(jalaliToIso(j));
        }}
        className={`field text-left ${invalid || (text && !ok) ? "field-error" : ""}`}
      />
      {showPeriod && value && ok && <p className="mt-1 text-[10.5px] font-bold text-mist">دورهٔ تسویه: {periodLabel(periodOfIso(value))}</p>}
    </div>
  );
}
