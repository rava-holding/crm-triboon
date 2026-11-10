import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { isProduction, requireEnv } from "./env";
import { parseMasterKey } from "./lib/secrets";
import { seed } from "./db/seed";
import { startDiscoveryWorker, sweepOrphanJobs } from "./discovery/runner";

const { db } = createDb(requireEnv("DATABASE_URL"));
// در استقرار، مایگریشن و ساخت مدیر اولیه با هر بالا آمدن اجرا می‌شود (idempotent)
if (process.env.AUTO_MIGRATE === "1") {
  await runMigrations(db);
  if (process.env.ADMIN_PASSWORD) {
    await seed(db, { username: process.env.ADMIN_USERNAME ?? "admin", password: process.env.ADMIN_PASSWORD, name: process.env.ADMIN_NAME ?? "مدیر سیستم" });
  }
}

// پروفایل‌های شرکتِ نیمه‌کاره دوباره قابل تحقیق می‌شوند؛ کشف‌های نیمه‌کاره را صف (ضربان کارگر) پس می‌گیرد
await sweepOrphanJobs(db).catch((e) => console.error("پاک‌سازی کارهای نیمه‌کاره ناموفق بود:", e));

const deps = { db, secretKey: parseMasterKey(requireEnv("APP_SECRET_KEY")), secureCookies: isProduction() };
const { app } = createServer(deps);
// کارگر صف کشف (DISCOVERY_WORKER=0 خاموشش می‌کند؛ بعداً می‌شود در فرایند جدا اجرا کرد)
startDiscoveryWorker(deps);

// با WEB_DIST (پوشهٔ build فرانت)، همین سرور فرانت را هم می‌دهد: فایل‌های ثابت + بازگشت به index.html برای مسیرهای SPA
if (process.env.WEB_DIST) {
  const root = process.env.WEB_DIST;
  // فایل‌های hash‌دار assets/ برای همیشه کش می‌شوند؛ index.html (و هر چیز دیگر) باید هر بار اعتبارسنجی شود،
  // وگرنه بعد از دیپلوی مرورگر ساعت‌ها باندل قدیمی را نشان می‌دهد
  const cacheHeader = (path: string, c: { header: (k: string, v: string) => void }) => c.header("Cache-Control", /(^|\/)assets\//.test(path) ? "public, max-age=31536000, immutable" : "no-cache");
  app.use("/*", serveStatic({ root, onFound: cacheHeader }));
  app.get("*", serveStatic({ root, path: "index.html", onFound: cacheHeader }));
}

const port = Number(process.env.API_PORT ?? 8787);
const hostname = process.env.API_HOST ?? "127.0.0.1";
serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`API on http://${hostname}:${port}/api${process.env.WEB_DIST ? " (+ web)" : ""}`);
});
