import { useEffect, useState } from "react";
import { toEnDigits } from "@triboon/shared";

function normalizeTime(raw: string): string {
  const clean = toEnDigits(raw).replace(/[^\d:]/g, "");
  const parts = clean.split(":");
  let h = 0;
  let m = 0;
  if (parts.length >= 2) {
    h = parseInt(parts[0] || "0", 10);
    m = parseInt((parts[1] || "0").slice(0, 2), 10);
  } else {
    const digits = clean.replace(/:/g, "");
    if (!digits) return "";
    if (digits.length <= 2) {
      h = parseInt(digits, 10);
      m = 0;
    } else if (digits.length === 3) {
      h = parseInt(digits.slice(0, 1), 10);
      m = parseInt(digits.slice(1, 3), 10);
    } else {
      h = parseInt(digits.slice(0, 2), 10);
      m = parseInt(digits.slice(2, 4), 10);
    }
  }
  if (Number.isNaN(h)) h = 0;
  if (Number.isNaN(m)) m = 0;
  h = Math.max(0, Math.min(23, h));
  m = Math.max(0, Math.min(59, m));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** ورودی ساعت ۲۴ساعته با پشتیبانی کامل از کیبورد فارسی و انگلیسی (HH:MM). */
export function TimeInput({
  value, onChange, disabled, ariaLabel = "ساعت", className = "",
}: {
  value: string; onChange: (v: string) => void; disabled?: boolean; ariaLabel?: string; className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const en = toEnDigits(e.target.value).replace(/[^\d:]/g, "");
    // افزودن خودکار «:» پس از تایپ ۲ رقم
    let next = en;
    if (!en.includes(":") && en.length > 2) {
      next = `${en.slice(0, 2)}:${en.slice(2, 4)}`;
    } else if (en.includes(":")) {
      const [h = "", m = ""] = en.split(":");
      next = `${h.slice(0, 2)}:${m.slice(0, 2)}`;
    }
    setDraft(next);
    if (/^\d{2}:\d{2}$/.test(next)) {
      const [hh, mm] = next.split(":").map(Number);
      if (hh <= 23 && mm <= 59) onChange(next);
    }
  };

  const handleBlur = () => {
    const norm = normalizeTime(draft);
    if (norm) {
      setDraft(norm);
      if (norm !== value) onChange(norm);
    } else {
      setDraft(value);
    }
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      dir="ltr"
      value={draft}
      disabled={disabled}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder="10:00"
      maxLength={5}
      aria-label={ariaLabel}
      className={`field text-center tabular-nums disabled:opacity-50 ${className}`}
    />
  );
}
