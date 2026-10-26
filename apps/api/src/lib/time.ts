/** نتیجهٔ db.execute (SQL خام) زمان‌ها را رشته برمی‌گرداند؛ این‌جا به ISO یکدست می‌شود. */
export const toIso = (v: Date | string | null | undefined): string | null => (v ? new Date(v).toISOString() : null);

/** پارامتر زمان برای SQL خام: رشتهٔ ISO با cast صریح (bind کردن Date در sql`` خطا می‌دهد). */
import { sql } from "drizzle-orm";
export const tsParam = (d: Date) => sql`${d.toISOString()}::timestamptz`;
