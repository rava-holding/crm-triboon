/** خواندن و اعتبارسنجی متغیرهای محیطی؛ نبودِ مقدار ضروری همان ابتدا خطا می‌دهد. */
export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`متغیر محیطی ${name} تنظیم نشده است (فایل .env را از روی .env.example بسازید).`);
  return v;
}

export const isProduction = () => process.env.NODE_ENV === "production";
