// Run with Vite on port 5173. No real accounts or provider requests.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const [colorScheme, width] of [["dark", 390], ["light", 1366], ["light", 390], ["dark", 1366]]) {
    const page = await browser.newPage({ colorScheme, viewport: { width, height: 900 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", e => { errors.push(e); console.error(e.message); });
    const data = {
      "/auth/me": { id: "1", name: "مدیر", username: "admin", role: "admin" },
      "/requests": { items: [], total: 0 }, "/requests/counts": {}, "/calls/queue": { due: [], later: [] },
      "/catalog/tree": { products: [], categories: [] }, "/suppliers/filters": { categories: [] },
    };
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    await page.route("**/api/**", async route => {
      const path = new URL(route.request().url()).pathname.slice(4);
      if (path === "/requests" && !route.request().url().includes("paged=")) return route.fulfill({ json: [] });
      if (path === "/catalog/suggest") {
        const { title } = route.request().postDataJSON();
        const old = title === "پوشاک";
        if (old) await delayed;
        return route.fulfill({ json: {
          products: [{ id: old ? 3 : 1, name: title, categoryId: old ? 4 : 2 }],
          categoryId: old ? 4 : 2, categoryName: old ? "لباس" : "بسته‌بندی", reason: "تطابق با کاتالوگ",
        } });
      }
      return route.fulfill({ json: data[path] ?? [] });
    });
    await page.goto("http://127.0.0.1:5173/request#new", { waitUntil: "domcontentloaded" });
    const title = page.getByTestId("request-form-title");
    const submit = page.getByTestId("request-form-submit");
    const category = page.getByTestId("category-tree-picker-trigger");
    const older = page.waitForRequest("**/api/catalog/suggest");
    await title.fill("پوشاک");
    await older;
    assert.ok(await submit.isDisabled());
    await title.fill("جعبه");
    const chip = page.getByRole("button", { name: "حذف جعبه" });
    await chip.waitFor();
    const response = page.waitForResponse("**/api/catalog/suggest");
    release();
    await (await response).finished();
    const dialog = page.getByRole("dialog", { name: "ثبت نیاز جدید" });
    await page.evaluate(() => document.fonts.ready);
    await dialog.screenshot({ path: "/tmp/request-" + colorScheme + width + ".png", animations: "disabled" });
    assert.ok(await submit.isEnabled());
    assert.match(await category.innerText(), /بسته‌بندی/);
    assert.ok(await chip.isVisible());
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await chip.click();
    await page.getByTestId("suggest-retry").click();
    await page.locator('[data-testid=suggest-status] [aria-busy=false]').waitFor();
    assert.equal(await chip.count(), 0);
    await title.fill("جعبه مقوایی");
    await page.getByRole("button", { name: "حذف جعبه مقوایی" }).waitFor();
    const sent = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/api/requests"));
    await submit.click();
    const body = (await sent).postDataJSON();
    assert.deepEqual(body.productIds, [1]);
    assert.equal(body.categoryId, 2);
    assert.equal(errors.length, 0);
    await page.close();
    console.log(colorScheme, width, "OK");
  }
} finally {
  await browser.close();
}
