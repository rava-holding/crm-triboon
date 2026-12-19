import { isRelatedListing } from "./product-intent";
import { normalizeFa, squashKey } from "@triboon/shared";

const article = /چیست|چگونه|کاربردهای|کاربرد |راهنمای (?:کامل|خرید|استفاده)|نحوه [ی ]*استفاده|آموزش (?:استفاده|خرید|فعال)|نقد و بررسی|معرفی بهترین|دانلود (?:اپلیکیشن|برنامه)/u;
const editorialPath = /\/(?:blog|magazine|mag|news|article[s]?|wiki|apps?|download|learn)(?:[/?#.]|$)/i;
const commerce = /فروش|قیمت|سفارش|خرید|تولید|توزیع|پخش|تامین|عرضه|نمایندگی|تومان|استعلام|سبد خرید|ارائه|خدمات|مشاوره|پیمانکار|اجاره|رزرو|shop|price|store|order|supplier/i;

export function commercialResult(title: string, url = "", snippet = "") {
  const name = normalizeFa(title);
  if (article.test(name) || editorialPath.test(url)) return false;
  return commerce.test(name + " " + snippet) || /\/(?:product[s]?|shop|services?|store)(?:[/?#-]|$)/i.test(url);
}

export function relevantOffer(need: string, title: string, url = "", snippet = "") {
  if (!commercialResult(title, url, snippet)) return false;
  const evidence = squashKey(title + " " + snippet);
  const subject = squashKey(need);
  if (/مبلماناداری|مبلاداری/.test(subject)) {
    return /(?:مبلمان|مبل|میز|صندلی|پارتیشن|تجهیزات|تجهیز)(?:اداری|مدیریت|کارمند|کنفرانس|دفتر|فضایاداری)|officefurniture/i.test(evidence)
      || (/اداری|دفترکار|مدیریتی/.test(evidence) && /مبلمان|صندلی|میزکار|پارتیشن/.test(evidence));
  }
  if (/اکانتهوشمصنوعی/.test(subject)) {
    return /اکانت|اشتراک|لایسنس|حسابکاربری/.test(evidence)
      && /هوشمصنوعی|chatgpt|چتجیپیتی|gemini|claude|کلود|جمنای|midjourney/i.test(evidence);
  }
  if (/گیفتکارت|گیفکارت/.test(subject)) {
    if (!/گیفت?کارت|کارتهایهدیه|کارتهدیه|giftcard/i.test(evidence)) return false;
    if (/اپل|ایتونز|آیتونز|apple/i.test(subject) && !/اپل|اپاستور|[اآ]یتونز|apple|itunes/i.test(evidence)) return false;
    // A generic "buy" headline alone can describe a third-party app or guide.
    return /تومان|قیمت|فروش|تحویل|سفارش|افزودنبهسبد|خریدمستقیم|موجودی|دلار|ریجن|پرداخت/.test(evidence)
      || /\/(?:products?|shop|store)\//i.test(url);
  }
  return isRelatedListing(need, title);
}
