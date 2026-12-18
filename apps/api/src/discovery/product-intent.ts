import { normalizeFa } from "@triboon/shared";

const canonical = (value: string) => normalizeFa(value).toLowerCase()
  .replace(/میزو صندلی/g, "میز و صندلی").replace(/میزناهارخوری/g, "میز ناهارخوری")
  .replace(/آ/g, "ا").replace(/تلوزیون|\b(?:tv|television)\b/g, "تلویزیون")
  .replace(/\biphone\b/g, "ایفون").replace(/ناهار|نهار/g, "ناهار")
  .replace(/اسپرسو ساز/g, "اسپرسوساز").replace(/قهوه ساز/g, "قهوهساز")
  .replace(/(?:ناهار|غذا) ?خوری/g, "ناهارخوری").replace(/تولید کننده/g, "تولیدکننده")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const secondary = /(?:^| )(?:لوازم جانبی|قطعات|تعمیرات?|تعمیر|تعمیرگاه|فروشندگان|لوازم|قطعه|گلس|براکت|جلد|کاور محافظ|درب|دستگیره|کمپرسور|نصاب|نصب|اموزش|اجاره|کاور|محافظ|قاب|پایه|کیف|بند|کنترل|ریموت|شارژر|رومیزی|اسیاب|باتری|کابل|روکش|میز|استند|فیلتر|کارتریج|کیسه|پد|شیشه|اسپری)(?: مخصوص| برای| مناسب| سازگار با| دیواری| جایگزین| محافظ| خرید| گوشی| هوشمند| چوبی| ی| فلزی| صندلی| صفحه| نمایش| مدل){0,3}$/u;
const editorial = /بهترین (?:مرکز|تولیدی|مراکز|فروشگاه|عمده فروش)|معرفی (?:مراکز|فروشگاه|فروشندگان)|لیست فروشندگان|قیمت از فروشگاه|راهنمای (?:خرید|سایز|انتخاب)|اگهی ها در|نقد و بررسی|مقایسه بین فروشگاه/;

export function isDirectoryHeading(value: string) {
  return editorial.test(canonical(value));
}

export function productSubject(need: string) {
  return canonical(need).replace(/^(?:(?:درخواست|جهت|تهیه|خرید|فروش|سفارش|تامین کننده|تامینکننده|تامین|فروشگاه|تولیدکننده|انواع|عمده|قیمت|تعداد|[0-9]+ (?:عدد|دستگاه|بسته)) )+/, "")
    .replace(/ (?:برای (?:شرکت|سازمان).*|برای (?:رستوران|هتل|کافه|مدرسه|اداره)|عمده|سازمانی|به صورت عمده|در [^ ]+|تهران|شیراز|اصفهان|مشهد|تبریز|کرج)$/, "");
}

export function isRelatedListing(need: string, value: string) {
  const subject = productSubject(need);
  if (!subject) return false;
  const text = canonical(value);
  if (editorial.test(text)) return false;
  // A coordinated need can appear as separate catalogue items, in either order.
  // Keep each model and its qualifiers together.
  const parts = subject.split(" و ");
  if (parts.length === 2 && parts.every(p => p.length >= 2 && !/^\d/.test(p))) {
    return parts.every(p => matchesTerms(p, text));
  }
  return matchesTerms(subject, text);
}

function matchesTerms(subject: string, text: string) {
  const terms = subject.split(" ");
  // Match whole words and model numbers, allowing intervening brands and adjectives.
  const tokens = text.split(" ");
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== terms[0] && tokens[i] !== terms[0] + "ها" && tokens[i] !== terms[0] + "های") continue;
    const prefix = tokens.slice(Math.max(0, i - 6), i).join(" ");
    if (secondary.test(prefix)) continue;
    let j = i + 1;
    if (terms.slice(1).every(term => {
      const offset = tokens.slice(j, j + 4).indexOf(term);
      const k = j + offset;
      if (offset < 0 || (/^\d/.test(term) && tokens.slice(j, k).some(t => /\d/.test(t)))) return false;
      j = k + 1;
      return true;
    })) return true;
  }
  return false;
}
