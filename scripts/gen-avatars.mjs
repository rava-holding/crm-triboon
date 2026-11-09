#!/usr/bin/env node
// ساخت آواتارهای پیش‌فرض (سبک Notion) از قطعات https://github.com/mayandev/notion-avatar (دارایی‌ها CC0).
// استفاده: node scripts/gen-avatars.mjs <مسیر-کلون-notion-avatar> [تعداد=48]
// خروجی: apps/web/public/avatars/n-XX.svg (ترکیب ثابت با seed، تا نتیجه قابل تکرار باشد)
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
// برش مربعی دور هر چهره (محاسبه‌شده با getBBox در مرورگر) تا چهره دایره را پر کند؛ اگر نبود، کل بوم ۱۰۸۰
let boxes = [];
try { boxes = JSON.parse(readFileSync(new URL("./avatar-viewboxes.json", import.meta.url), "utf8")); } catch { /* اختیاری */ }

const src = process.argv[2];
const total = Number(process.argv[3] ?? 48);
if (!src) { console.error("مسیر کلون notion-avatar را بدهید"); process.exit(1); }
const parts = join(src, "public/avatar/preview");
const counts = { face: 15, nose: 13, mouth: 19, eyes: 13, eyebrows: 15, glasses: 14, hair: 58 };
const order = ["face", "nose", "mouth", "eyes", "eyebrows", "glasses", "hair"];
const filter = `<defs><filter id="f" x="-20%" y="-20%" width="140%" height="140%" filterUnits="objectBoundingBox" primitiveUnits="userSpaceOnUse" color-interpolation-filters="linearRGB"><feMorphology operator="dilate" radius="20 20" in="SourceAlpha" result="m"/><feFlood flood-color="#ffffff" flood-opacity="1" result="fl"/><feComposite in="fl" in2="m" operator="in" result="c"/><feMerge><feMergeNode in="c"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;

let s = 1234567;
const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
const out = join("apps/web/public/avatars");
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (/^n-\d+\.svg$/.test(f)) rmSync(join(out, f));

const seen = new Set();
for (let i = 0; i < total; i++) {
  let cfg;
  do { cfg = Object.fromEntries(order.map((k) => [k, Math.floor(rnd() * (counts[k] + 1))])); } while (seen.has(JSON.stringify(cfg)));
  seen.add(JSON.stringify(cfg));
  const groups = order.map((k) => {
    const raw = readFileSync(join(parts, k, `${cfg[k]}.svg`), "utf8");
    const inner = raw.replace(/<svg[^>]*>/, "").replace("</svg>", "");
    return `<g ${k === "face" ? 'fill="#ffffff"' : ""}>${inner}</g>`;
  });
  const svg = `<svg viewBox="${boxes[i] ? boxes[i].join(" ").replace(/^(\S+) (\S+) (\S+)$/, "$1 $2 $3 $3") : "0 0 1080 1080"}" fill="none" xmlns="http://www.w3.org/2000/svg">${filter}<g filter="url(#f)">${groups.join("")}</g></svg>`.replace(/\s*\n\s*/g, "");
  writeFileSync(join(out, `n-${String(i).padStart(2, "0")}.svg`), svg);
}
console.log(`ساخته شد: ${total} آواتار در ${out}`);
