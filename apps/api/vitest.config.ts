import { defineConfig } from "vitest/config";

// TEST_DATABASE_URL از .env ریشه؛ تست‌های یکپارچه بدون آن رد (skip) می‌شوند
try {
  const envPath = decodeURIComponent(new URL("../../.env", import.meta.url).pathname);
  process.loadEnvFile(envPath);
} catch { /* .env اختیاری است */ }

export default defineConfig({
  test: {
    fileParallelism: false,
 
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // رندر با مرورگر در تست‌ها خاموش است (کند و وابسته به نصب Chromium)
    env: {
      RENDER_ENABLED: "0",
      SITE_CACHE: "0",
      SITE_DOMAIN_GAP_MS: "0",
      TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
    },
  },
});
