/* ممیزی خودکار UX/UI: همهٔ نقش‌ها × صفحه‌ها × دسکتاپ/موبایل/تیره.
 * خطای کنسول و شبکه، قواعد دسترس‌پذیری axe، بیرون‌زدگی افقی، رقم لاتین در متن فارسی و اهداف لمسی کوچک.
 * اجرا (سرور dev باید بالا باشد): `pnpm audit:ux`؛ خروجی در AUDIT_OUT (پیش‌فرض ./ux-audit-out).
 * کاربران آزمایشی qa-* با رمز AUDIT_PASS ساخته می‌شوند اگر نباشند (فقط روی دیتابیس توسعه اجرا کنید). */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const AXE = require.resolve("axe-core/axe.min.js");
const base = process.env.AUDIT_BASE ?? "http://localhost:5174";
const out = process.env.AUDIT_OUT ?? "ux-audit-out";
const pass = process.env.AUDIT_PASS ?? "QaAudit#2026x";
const admin = [process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD];
if (!admin[0] || !admin[1]) throw new Error("ADMIN_USERNAME/ADMIN_PASSWORD لازم است");
mkdirSync(`${out}/shots`, { recursive: true });

const ROLES = {
  admin: { creds: admin },
  manager: { user: "qa-mgr", name: "مدیر تهاتر آزمایشی", role: "manager" },
  specialist: { user: "qa-spec", name: "کارشناس آزمایشی", role: "specialist" },
  finance: { user: "qa-fin", name: "مالی آزمایشی", role: "finance" },
  org: { user: "qa-org", name: "شرکت گروه آزمایشی", role: "org_member", org: "avisheh" },
};
const VIEWS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  dark: { viewport: { width: 1440, height: 900 }, dark: true },
};
const pickRoles = (process.env.AUDIT_ROLES ?? Object.keys(ROLES).join(",")).split(",");
const pickViews = (process.env.AUDIT_VIEWS ?? Object.keys(VIEWS).join(",")).split(",");

const browser = await chromium.launch();

/** ورود در یک کانتکست و برگرداندن صفحه */
async function login(ctx, [u, p]) {
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await page.fill("input:not([type=password])", u);
  await page.fill("input[type=password]", p);
  await page.click("button[type=submit]");
  await page.waitForURL((x) => !x.pathname.startsWith("/login"), { timeout: 15000 });
  return page;
}

// ---- آماده‌سازی: کاربران آزمایشی و شناسه‌های نمونه
const setupCtx = await browser.newContext();
const setup = await login(setupCtx, admin);
const api = async (path, init = {}) => setup.evaluate(async ([p, i]) => {
  const r = await fetch(`/api${p}`, { method: i.method ?? "GET", headers: i.body ? { "content-type": "application/json" } : {}, body: i.body ? JSON.stringify(i.body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}, [path, init]);
const orgs = (await api("/organizations")).data ?? [];
for (const [key, r] of Object.entries(ROLES)) {
  if (r.creds) continue;
  const orgId = r.org ? orgs.find((o) => o.code === r.org)?.id ?? null : 1;
  const res = await api("/users", { method: "POST", body: { username: r.user, name: r.name, role: r.role, password: pass, organizationId: orgId } });
  if (res.status !== 201 && res.status !== 409) console.warn(`ساخت ${key}: ${res.status} ${JSON.stringify(res.data)}`);
  r.creds = [r.user, pass];
}
const supplierId = (await api("/suppliers?sort=calls")).data?.items?.[0]?.id;
const requestId = (await api("/requests")).data?.[0]?.id;
const accountId = (await api("/accounts")).data?.rows?.[0]?.supplier?.id;
await setupCtx.close();

const ROUTES = [
  "/", "/calls", "/suppliers", supplierId && `/suppliers/${supplierId}`, "/deals", "/accounts", accountId && `/accounts/${accountId}`,
  "/request", requestId && `/request/${requestId}`, "/discovery", "/pipeline", "/pipeline#list", "/reports", "/reports#settlements", "/reports#entries",
  "/settings/users", "/settings/lists", "/settings/rules", "/settings/schemes", "/settings/scoring", "/settings/mcp", "/settings/general",
].filter(Boolean);

/** بررسی‌های درون صفحه (بدون axe) */
const pageChecks = () => {
  const vw = innerWidth;
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05; };
  const scrollParent = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return p; } return null; };
  const sel = (el) => { const id = el.id ? `#${el.id}` : ""; const cls = typeof el.className === "string" ? `.${el.className.trim().split(/\s+/).slice(0, 3).join(".")}` : ""; return `${el.tagName.toLowerCase()}${id}${cls}`.slice(0, 120); };
  const res = { overflowX: document.documentElement.scrollWidth > vw + 1, outside: [], latin: [], small: [], unnamed: [] };
  for (const el of document.body.querySelectorAll("*")) {
    if (!visible(el) || scrollParent(el)) continue;
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 2 || r.left < -2) && res.outside.length < 6) res.outside.push(`${sel(el)} [${Math.round(r.left)}..${Math.round(r.right)}]`);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent.trim();
    const el = n.parentElement;
    if (!t || !/[0-9]/.test(t) || /[A-Za-z]/.test(t) || !el || !visible(el)) continue;
    if (el.closest("[dir=ltr], input, textarea, code, kbd, svg, .ltr")) continue;
    if (res.latin.length < 8) res.latin.push(t.slice(0, 50));
  }
  for (const el of document.querySelectorAll("button, a[href], [role=button], input[type=checkbox], input[type=radio], select")) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    const labelledBy = (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
    const forLabel = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent ?? "" : "";
    // فیلد داخل <label> نامش را از متن همان برچسب می‌گیرد
    const wrap = el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" ? el.closest("label")?.textContent ?? "" : "";
    const name = (el.getAttribute("aria-label") || labelledBy || forLabel || wrap || el.getAttribute("title") || (el.tagName === "INPUT" ? el.getAttribute("placeholder") : el.textContent) || "").trim();
    if (!name && !el.querySelector("img[alt]") && res.unnamed.length < 8) res.unnamed.push(sel(el));
    if ((r.width < 24 || r.height < 24) && el.tagName !== "INPUT" && res.small.length < 8) res.small.push(`${sel(el)} ${Math.round(r.width)}×${Math.round(r.height)} «${name.slice(0, 20)}»`);
  }
  return res;
};

const results = [];
for (const roleKey of pickRoles) {
  for (const viewKey of pickViews) {
    if (viewKey !== "desktop" && roleKey !== "admin" && roleKey !== "specialist") continue; // ماتریس کامل فقط برای دو نقش اصلی
    const v = VIEWS[viewKey];
    const ctx = await browser.newContext({ viewport: v.viewport, isMobile: v.isMobile, hasTouch: v.hasTouch, locale: "fa-IR", colorScheme: v.dark ? "dark" : "light" });
    if (v.dark) await ctx.addInitScript(() => { try { localStorage.setItem("triboon-theme", "dark"); } catch { /* */ } });
    let page;
    try { page = await login(ctx, ROLES[roleKey].creds); } catch (e) { results.push({ role: roleKey, view: viewKey, route: "/login", fatal: String(e).slice(0, 200) }); await ctx.close(); continue; }
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message.slice(0, 160)}`));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text().slice(0, 160)}`); });
    page.on("response", (r) => { const u = r.url(); if (r.status() >= 400 && u.includes("/api/") && !u.includes("/auth/me") && !/\/avatars\/[0-9a-f-]{36}/.test(u)) errors.push(`${r.status()} ${u.replace(base, "")}`); });
    // AUDIT_ROUTES=/,/pipeline → فقط همین مسیرها (پیشوند هم کافی است، مثلاً /suppliers/)
    const only = process.env.AUDIT_ROUTES?.split(",").filter(Boolean);
    for (const route of only ? ROUTES.filter((r) => only.some((o) => r === o || (o.length > 1 && o.endsWith("/") && r.startsWith(o)))) : ROUTES) {
      errors.length = 0;
      const [path, hash] = route.split("#");
      await page.goto(base + path).catch(() => {});
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      if (hash === "list") await page.getByRole("button", { name: /^لیست$/ }).first().click({ timeout: 2000 }).catch(() => {});
      if (hash === "settlements") await page.getByRole("button", { name: "تسویهٔ ماهانه" }).first().click({ timeout: 2000 }).catch(() => {});
      if (hash === "entries") await page.getByRole("button", { name: "کمیسیون توافق‌ها" }).first().click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(700);
      const landed = new URL(page.url()).pathname;
      const redirected = landed !== path;
      const checks = redirected ? null : await page.evaluate(pageChecks).catch((e) => ({ error: String(e) }));
      let axe = [];
      if (!redirected) {
        await page.addScriptTag({ path: AXE }).catch(() => {});
        axe = await page.evaluate(async () => {
          // eslint-disable-next-line no-undef
          const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, resultTypes: ["violations"] });
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} — ${(n.failureSummary || "").split("\n").slice(1, 2).join("").trim().slice(0, 120)}`) }));
        }).catch((e) => [{ id: "axe-error", help: String(e).slice(0, 120), nodes: 0, targets: [] }]);
        if (viewKey !== "dark" || roleKey === "admin") await page.screenshot({ path: `${out}/shots/${roleKey}-${viewKey}${route.replace(/[/#]/g, "_")}.png` }).catch(() => {});
      }
      results.push({ role: roleKey, view: viewKey, route, landed, redirected, errors: [...new Set(errors)], checks, axe });
      process.stdout.write(`${roleKey}/${viewKey} ${route}${redirected ? ` → ${landed}` : ""} ${errors.length ? `⚠${errors.length}` : ""} ${axe.length ? `axe:${axe.length}` : ""}\n`);
    }
    await ctx.close();
  }
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(results, null, 1));

// ---- خلاصهٔ markdown
const lines = ["# گزارش ممیزی خودکار", ""];
const byRule = new Map();
for (const r of results) for (const a of r.axe ?? []) {
  const k = a.id;
  const e = byRule.get(k) ?? { help: a.help, impact: a.impact, pages: [], nodes: 0, samples: new Set() };
  e.pages.push(`${r.role}/${r.view}${r.route}`); e.nodes += a.nodes; a.targets.forEach((t) => e.samples.size < 6 && e.samples.add(t));
  byRule.set(k, e);
}
lines.push("## قواعد axe", "");
for (const [k, e] of [...byRule].sort((a, b) => b[1].nodes - a[1].nodes)) {
  lines.push(`### ${k} (${e.impact}) — ${e.nodes} مورد در ${e.pages.length} صفحه`, e.help, "", ...[...e.samples].map((s) => `- \`${s}\``), "", `صفحه‌ها: ${[...new Set(e.pages)].slice(0, 12).join("، ")}`, "");
}
lines.push("## خطاهای کنسول و شبکه", "");
for (const r of results) if (r.errors?.length || r.fatal) lines.push(`- ${r.role}/${r.view}${r.route}: ${(r.errors ?? []).concat(r.fatal ?? []).join(" | ")}`);
lines.push("", "## بیرون‌زدگی، رقم لاتین، اهداف کوچک، کنترل بی‌نام", "");
for (const r of results) {
  const c = r.checks;
  if (!c || c.error) continue;
  const bits = [];
  if (c.overflowX) bits.push("اسکرول افقی صفحه");
  if (c.outside.length) bits.push(`بیرون از صفحه: ${c.outside.join("، ")}`);
  if (c.latin.length) bits.push(`رقم لاتین: ${c.latin.map((t) => `«${t}»`).join("، ")}`);
  if (c.unnamed.length) bits.push(`بی‌نام: ${c.unnamed.join("، ")}`);
  if (c.small.length && r.view === "mobile") bits.push(`هدف کوچک: ${c.small.join("، ")}`);
  if (bits.length) lines.push(`- **${r.role}/${r.view}${r.route}** — ${bits.join(" · ")}`);
}
lines.push("", "## مسیرهای بسته‌شده برای نقش (ریدایرکت)", "");
for (const r of results) if (r.redirected) lines.push(`- ${r.role}/${r.view}${r.route} → ${r.landed}`);
writeFileSync(`${out}/report.md`, lines.join("\n"));
console.log(`\nگزارش: ${out}/report.md`);
