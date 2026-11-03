import { useEffect, useRef, useState } from "react";

/**
 * پیش‌نویس فرم‌های بلند: هر تغییر در localStorage ذخیره می‌شود تا قطع‌شدن اینترنت، رفرش یا بسته‌شدن اشتباهی پنجره
 * باعث نشود کاربر فرم را از اول پر کند. فایل‌ها ذخیره نمی‌شوند. بعد از ثبت موفق یا «انصراف» صریح، پیش‌نویس پاک می‌شود.
 */
const PREFIX = "triboon.draft:";

export function readDraft<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    const v = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" ? (v as Partial<T>) : null;
  } catch { return null; }
}

export function clearDraft(key: string) {
  try { localStorage.removeItem(PREFIX + key); } catch { /* حالت خصوصی یا مسدود */ }
}

/** snapshot را با کمی تأخیر ذخیره می‌کند؛ وقتی `empty` است پیش‌نویس را پاک می‌کند. */
export function useDraftSave(key: string, snapshot: unknown, empty: boolean) {
  const json = JSON.stringify(snapshot);
  const latest = useRef({ json, empty });
  latest.current = { json, empty };
  useEffect(() => {
    const t = setTimeout(() => {
      try { if (empty) localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, json); } catch { /* ignore */ }
    }, 300);
    return () => clearTimeout(t);
  }, [key, json, empty]);
  // اگر کاربر درست وسط تایپ صفحه را ببندد، آخرین حالت هم ذخیره شود
  useEffect(() => {
    const flush = () => { const l = latest.current; try { if (!l.empty) localStorage.setItem(PREFIX + key, l.json); } catch { /* ignore */ } };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [key]);
}

/** پیش‌نویسِ یک متنِ تک‌فیلدی (مثل یادداشت تماس)؛ `clear` را بعد از ثبت موفق صدا بزنید. */
export function useDraftText(key: string): [string, (v: string) => void, () => void] {
  const [text, setText] = useState(() => readDraft<{ t: string }>(key)?.t ?? "");
  useDraftSave(key, { t: text }, !text.trim());
  return [text, setText, () => { clearDraft(key); setText(""); }];
}
