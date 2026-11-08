/* مسیر کامل: ورود ← تأمین‌کننده ← نیاز ← کشف داخلی ← پایپ‌لاین ← تماس ← توافق ← تسویه ← پرداخت.
 * اجرا: `pnpm e2e` (سرور تازه روی DB تست بالا می‌آید). مرورگر: E2E_CHROME یا Chromium نصب‌شدهٔ playwright. */
import { chromium } from "playwright";

const base = process.env.E2E_BASE ?? "http://127.0.0.1:8799";
const user = process.env.E2E_USER ?? "admin";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
if (!pass) throw new Error("E2E_PASS یا ADMIN_PASSWORD را تنظیم کنید");

const browser = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}) });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR", colorScheme: "dark" })).newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/api/") && !r.url().includes("/auth/me")) problems.push(`${r.status()} ${r.url()}`); });

process.on("unhandledRejection", async (e) => { await page.screenshot({ path: process.env.E2E_SHOT ?? "e2e-failure.png" }).catch(() => {}); console.error(e); process.exit(1); });
let step = 0;
const ok = (msg) => console.log(`✓ ${++step}. ${msg}`);
const expectText = async (text, timeout = 8000) => { await page.getByText(text, { exact: false }).first().waitFor({ timeout }); };

await page.goto(`${base}/login`);
await page.fill("input:not([type=password])", user);
await page.fill("input[type=password]", pass);
await page.click("button[type=submit]");
await page.waitForURL((u) => !u.pathname.startsWith("/login"));
ok("ورود");

await page.goto(`${base}/suppliers`);
await page.click("button:has-text('افزودن تأمین‌کننده')");
await page.fill("form input >> nth=0", "قهوه آزمایشی");
await page.fill("input[placeholder='example.ir']", "e2e-coffee.ir");
await page.fill("input[inputmode=tel]", "09121234567");
await page.click("button:has-text('ثبت تأمین‌کننده')");
await page.waitForURL(/\/suppliers\/[0-9a-f-]{36}/);
const supplierId = page.url().match(/suppliers\/([0-9a-f-]{36})/)[1];
ok("تأمین‌کنندهٔ دستی ساخته شد");

await page.goto(`${base}/request`);
// صفحهٔ نیازها اول فهرست است؛ فرم با دکمهٔ «ثبت نیاز جدید» در پنجره باز می‌شود
await page.click("main button:has-text('ثبت نیاز جدید')");
await page.fill("input[placeholder^='مثلاً: میکروفون']", "قهوهٔ دفتر e2e");
await page.click("form button[type=submit]:has-text('ثبت نیاز')");
await page.waitForURL(/\/request\/\d+$/);
const requestId = page.url().match(/request\/(\d+)$/)[1];
ok("نیاز ثبت شد و صفحهٔ نیاز باز شد");
await page.click("a:has-text('شروع کشف تأمین‌کننده')");
await page.waitForURL(/discovery\?request=\d+/);
ok("از صفحهٔ نیاز به کشف رفت");

await page.fill("input[placeholder^='جست‌وجوی نام']", "e2e-coffee");
await page.waitForSelector("button[aria-label='انتخاب']");
await page.click("button[aria-label='انتخاب']");
await page.click("button:has-text('افزودن')");
await expectText("به پایپ‌لاین اضافه شد");
ok("کاندید داخلی به پایپ‌لاین اضافه شد");

page.on("dialog", (d) => d.accept());
await page.goto(`${base}/request/${requestId}`);
await page.getByRole("combobox", { name: "مسئول", exact: true }).click();
await page.getByRole("option", { name: "مدیر" }).first().click();
await page.getByText("در جریان").first().waitFor();
await page.waitForFunction(() => document.body.innerText.includes("مدیر"), null, { timeout: 8000 });
ok("نیاز به یک کارشناس اساین شد و در صفحهٔ پیگیری دیده می‌شود");

await page.goto(`${base}/pipeline`);
await page.click("h4:has-text('قهوه آزمایشی')");
await page.click("button:has-text('ثبت تماس')");
await page.click("button:has-text('صحبت شد')");
await page.fill("textarea", "گفت لیست را می‌فرستد");
await page.locator("div.fixed[class*='z-[90]'] button:has-text('ثبت تماس')").last().click();
await expectText("تماس ثبت شد");
ok("تماس ثبت شد");

await page.waitForTimeout(600);
await page.click("button:has-text('ثبت توافق')");
await page.fill("input[placeholder='مبلغ (تومان)']", "20000000");
await page.click("button[type=submit]:has-text('ثبت توافق')");
await page.locator("h3:has-text('ثبت توافق')").waitFor({ state: "detached" });
ok("توافق با ردیف مبلغ ثبت شد و کارت موفق شد");

await page.goto(`${base}/deals`);
await expectText("قهوه آزمایشی");
ok("توافق در فهرست توافق‌ها");

await page.goto(`${base}/reports`);
await expectText("عملکرد افراد");
await expectText("۱ توافق").catch(() => {});
ok("گزارش عملکرد تیم باز شد");
await page.getByRole("button", { name: "تسویهٔ ماهانه" }).click();
await page.click("button:has-text('ساخت یا به‌روزرسانی')");
await expectText("پیش‌نویس");
await expectText("۴۰۰٬۰۰۰", 8000).catch(() => expectText("400,000"));
ok("پیش‌نویس تسویه با کمیسیون ۲٪ (۴۰۰٬۰۰۰ تومان) ساخته شد");

// تسویهٔ خودِ کاربر را خودش نمی‌تواند تأیید کند؛ پس مدیر دومی وارد می‌شود
{
  const r = page.context().request;
  const h = { "content-type": "application/json", origin: base };
  await r.post(`${base}/api/users`, { headers: h, data: { username: "e2e-approver", name: "تأییدکنندهٔ e2e", role: "admin", password: "e2e-approver-pass-1" } });
  await page.context().clearCookies();
  await page.goto(`${base}/login`);
  await page.fill("input:not([type=password])", "e2e-approver");
  await page.fill("input[type=password]", "e2e-approver-pass-1");
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto(`${base}/reports`);
  await page.getByRole("button", { name: "تسویهٔ ماهانه" }).click();
}
// هر مرحله یک پنجرهٔ تأیید با خلاصهٔ مبلغ و تیک «بررسی کردم» دارد
for (const [label, done] of [["تأیید مدیر", "تأیید مالی"], ["تأیید مالی", "ثبت پرداخت"], ["ثبت پرداخت", "پرداخت‌شده"]]) {
  await page.locator(`article button:has-text('${label}…')`).first().click();
  await page.locator("div.fixed[class*='z-[90]'] input[type=checkbox]").check();
  await page.locator(`div.fixed[class*='z-[90]'] button:has-text('${label}')`).last().click();
  await expectText(done);
}
ok("گردش تأیید مدیر ← مالی ← پرداخت");

// حساب فی‌مابین: تعهد لفظی ۵۰۰م، مصرف ۳۰۰م، لینک عمومی و اعتراض از پورتال بدون ورود
await page.goto(`${base}/accounts/${supplierId}?new=1`);
await page.fill("input[placeholder^='مثلاً: خرید تجهیزات']", "اعتبار لفظی e2e");
await page.fill("input[placeholder='۱٬۰۰۰٬۰۰۰٬۰۰۰']", "500000000");
await page.click("button:has-text('لفظی')");
await page.click("button:has-text('ثبت تعهد')");
await page.locator("button:has-text('ثبت استفاده')").first().click();
await page.fill("input[placeholder='۳۰۰٬۰۰۰٬۰۰۰']", "300000000");
await page.fill("input[placeholder^='مثلاً: ۱۰ دستگاه']", "۱۰ لپ‌تاپ");
await page.getByRole("button", { name: "ثبت", exact: true }).click();
await expectText("۲۰۰ میلیون");
ok("تعهد لفظی ۵۰۰م و مصرف ۳۰۰م ثبت شد؛ ۲۰۰م مانده است");
await page.getByRole("button", { name: "لینک اشتراک" }).click();
await page.getByRole("button", { name: /ساخت لینک/ }).click();
const link = await page.locator("input[readonly]").inputValue();
const guest = await browser.newPage();
await guest.goto(link);
await guest.getByText("۱۰ لپ‌تاپ").first().waitFor({ timeout: 8000 });
await guest.getByRole("button", { name: "اعتراض" }).first().click();
await guest.fill("textarea", "تعداد درست نیست");
await guest.getByRole("button", { name: "ثبت اعتراض" }).click();
await guest.getByText("اعتراض شما ثبت شد").waitFor({ timeout: 8000 });
await guest.close();
ok("طرف‌حساب بدون ورود حساب را دید و اعتراض ثبت کرد");

// MCP: روشن‌کردن، ساخت توکن و دیدن ابزارها با یک درخواست JSON-RPC خام
const api = page.context().request;
const hdr = { "content-type": "application/json", origin: base };
await api.put(`${base}/api/settings/mcp.enabled`, { headers: hdr, data: { value: true } });
const { token } = await (await api.post(`${base}/api/tokens`, { headers: hdr, data: { name: "e2e", scope: "write" } })).json();
const rpc = await fetch(`${base}/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
const tools = (await rpc.json()).result.tools.map((t) => t.name);
if (!tools.includes("create_deal") || !tools.includes("assign_request") || tools.length < 60) throw new Error(`ابزارهای MCP ناقص است: ${tools.length}`);
ok(`MCP با توکن شخصی ${tools.length} ابزار را نشان داد`);

await browser.close();
if (problems.length) { console.error("خطاهای شبکه/صفحه:\n" + problems.join("\n")); process.exit(1); }
console.log("همه چیز درست بود.");
