import { it, expect, vi } from "vitest";
import { offerProof, createOfferVerifier } from "./offer-verification";
import { isRelatedListing } from "./product-intent";
import { relevantFallbackQueries } from "./queries";
import { uniqueWebQueries, formatGoogleSearchPhrase } from "./query-phrases";
import * as fetcher from "../lib/safe-fetch";

it.each([
  ["تلویزیون", "میز تلویزیون"], ["تلویزیون", "خرید کنترل هوشمند تلویزیون"],
  ["تلویزیون", "تعمیر تلویزیون سونی"], ["کفش", "بند کفش"],
  ["آیفون ۱۸", "قاب گوشی آیفون ۱۸"], ["آیفون ۱۸", "iPhone 17 با 18 ماه ضمانت"],
  ["میز ناهار خوری", "رومیزی برای میز ناهارخوری"], ["یخچال", "کمپرسور یخچال"],
  ["قهوه", "آسیاب قهوه"], ["تلویزیون", "راهنمای خرید تلویزیون"],
])("rejects adjacent intent for %s in %s", (need, title) => {
  expect(offerProof(need, `<h1>${title}</h1>افزودن به سبد خرید`)).toBeNull();
});

it("accepts explicitly requested accessory, service, model, wholesale and catalogue", () => {
  expect(isRelatedListing("تعمیر تلویزیون", "مرکز تعمیر تلویزیون")).toBe(true);
  expect(offerProof("میز تلویزیون", "<h1>میز تلویزیون</h1>ثبت سفارش")).toBeTruthy();
  expect(offerProof("آیفون ۱۸", "<h1>Apple iPhone 18</h1>موجود در انبار")).toBeTruthy();
  expect(offerProof("میز ناهار خوری", "<h1>تولید کننده میز نهارخوری</h1>تماس با واحد فروش")).toBeTruthy();
  expect(offerProof("تلویزیون", "<article>TV سونی ۲۳٬۰۰۰٬۰۰۰ تومان</article>")).toBeTruthy();
});

it("does not transfer price across cards or accept unavailable offers", () => {
  expect(offerProof("تلویزیون", "<h1>تلویزیون</h1><article>تلویزیون ناموجود</article><article>یخچال 12000 تومان</article>")).toBeNull();
  const schema = (availability: string) => `<script type="application/ld+json">{"@type":"Product","name":"تلویزیون","offers":{"price":2000,"availability":"${availability}"}}</script><h1>تلویزیون</h1>ثبت سفارش`;
  expect(offerProof("تلویزیون", schema("OutOfStock"))).toBeNull();
  expect(offerProof("تلویزیون", schema("InStock"))).toContain("داده");
});

it("keeps an exact model across distinct web queries", () => {
  const phrases = relevantFallbackQueries({title:"آیفون ۱۸", product:null}, 7);
  const queries = uniqueWebQueries(phrases, "goods").map(q => formatGoogleSearchPhrase(q, "goods"));
  expect(queries.length).toBeGreaterThanOrEqual(5);
  expect(queries.every(q => q.includes("18") && !/تولید|خرید قیمت/.test(q))).toBe(true);
  expect(new Set(queries).size).toBe(queries.length);
});

it("checks independent page evidence once and rejects redirects, directories and query echoes", async () => {
  const get = vi.spyOn(fetcher, "safeFetch").mockImplementation(async url => ({
    url: url.includes("redirect") ? "https://other.ir" : url, status: 200,
    text: url.includes("echo") ? "<h1>کتاب</h1>ثبت سفارش" : '<meta property="og:site_name" content="فروشگاه آزما"><h1>تلویزیون</h1>ثبت سفارش',
    contentType: "text/html", location: null,
  }));
  try {
    const verify = createOfferVerifier("تلویزیون", new AbortController().signal);
    const shops = ["redirect.ir","echo.ir","itbazar.com","seller.ir"].map(domain => ({
      name: domain, domain, city:null, source:"ai", evidence:"«تلویزیون»: فروشگاه",
    }));
    expect((await verify(shops)).map(s=>s.domain)).toEqual(["seller.ir"]);
    expect(shops[3].name).toBe("آزما");
    await verify(shops);
    expect(get).toHaveBeenCalledTimes(3);
  } finally { get.mockRestore(); }
});

it("keeps checking new domains after the first 40 mixed hits", async () => {
  const get = vi.spyOn(fetcher, "safeFetch").mockImplementation(async url => ({
    url, status: 200, contentType: "text/html", location: null,
    text: url.includes("stand") ? "<h1>میز تلویزیون</h1>ثبت سفارش" : "<h1>تلویزیون</h1>ثبت سفارش",
  }));
  try {
    const verify = createOfferVerifier("تلویزیون", new AbortController().signal);
    const batch = (prefix: string, count: number) => Array.from({length: count}, (_, i) => ({
      name: prefix, domain: prefix + i + ".ir", source: "google", evidence: "خرید تلویزیون", city: null,
    }));
    const first = await verify([...batch("shop", 25), ...batch("stand", 15)]);
    expect(first).toHaveLength(25);
    const more = await verify(batch("more", 15));
    expect(new Set([...first, ...more].map(s => s.domain)).size).toBe(40);
  } finally { get.mockRestore(); }
});

it("distinguishes a dining table from a stand and a directory with product recommendations", () => {
  const item = "<article>میز غذاخوری چوبی ۴۰٬۰۰۰٬۰۰۰ تومان</article>";
  expect(offerProof("میز ناهار خوری", item)).toBeTruthy();
  for (const heading of ["پایه‌ی فلزی میز ناهارخوری", "۵ تا از بهترین مراکز خرید میز ناهارخوری"]) {
    expect(offerProof("میز ناهارخوری", "<h1>" + heading + "</h1>" + item)).toBeNull();
  }
});

it("recognizes price before or after currency without counting sold-out items", () => {
  const card = "<article>میز ناهارخوری مدل DT10 تومان ۱۲,۸۳۰,۰۰۰";
  expect(offerProof("میز ناهارخوری", card + " فروخته شد</article>")).toBeNull();
  expect(offerProof("میز ناهارخوری", card + "</article>")).toBeTruthy();
});

it("can prepare 30 distinct web searches without changing the product", () => {
  const title = "میز ناهارخوری";
  const list = relevantFallbackQueries({title, product:title}, 30);
  const web = uniqueWebQueries(list, "goods").map(q => formatGoogleSearchPhrase(q, "goods"));
  expect(web).toHaveLength(30);
  expect(web.every(q => q.includes(title) && !/^خرید (?:فروشنده|لیست قیمت|عرضه)/.test(q))).toBe(true);
});

it("checks one same-domain product and keeps its URL as evidence", async () => {
  const get = vi.spyOn(fetcher, "safeFetch").mockImplementation(async url => ({
    url, status: 200, contentType: "text/html", location: null,
    text: url.endsWith("/product/desk") ? "<h1>میز غذاخوری</h1>ثبت سفارش" :
      '<a href="https://other.ir/product/desk">میز غذاخوری</a><a href="/product/desk?add-to-cart=3">میز غذاخوری</a><a href="/product/desk">میز ناهار خوری</a>',
  }));
  try {
    const verify = createOfferVerifier("میز ناهارخوری", new AbortController().signal);
    const shops = await verify([{ name:"فروشگاه",domain:"shop.ir",city:null,source:"google",evidence:"فروشگاه" }]);
    expect(shops[0]?.pageUrl).toBe("https://shop.ir/product/desk");
    expect(get).toHaveBeenCalledTimes(2);
  } finally { get.mockRestore(); }
});

it("requires both requested products and keeps accessory exclusions", () => {
  const page = "<article>میز اداری ۳۰۰۰۰ تومان</article><article>صندلی گردان ۶۰۰۰۰ تومان</article>";
  expect(offerProof("میز و صندلی", page)).toBeTruthy();
  expect(offerProof("میز و صندلی", page.replace("صندلی", "روکش صندلی"))).toBeNull();
  expect(offerProof("میز و صندلی", page.replace("صندلی", "صندلی ناموجود"))).toBeNull();
  expect(isRelatedListing("میز و صندلی","تولید میزو صندلی")).toBe(true);
});

it("checks independent catalogue links on a manufacturer's own site", () => {
  const page = '<h1>تولیدی چوب</h1><a href="/tables">میز اداری</a><a href="/chairs">صندلی</a>تماس با واحد فروش';
  const proof = (html:string) => offerProof("میز و صندلی", html, "https://shop.ir/");
  expect(proof(page)).toContain("کاتالوگ");
  expect(proof(page.replace('/chairs','https://other.ir/chairs'))).toBeNull();
  expect(proof(page.replace('/chairs','/blog/chairs'))).toBeNull();
  expect(offerProof("میز و صندلی", page, "https://shop.ir/article/guide")).toBeNull();
});

it("publishes verified offers before slow hosts finish and skips directories", async () => {
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const get = vi.spyOn(fetcher, "safeFetch").mockImplementation(async url => {
    if (url.includes("slow")) await slow;
    return { url, text:"<article>میز و صندلی 50000 تومان</article>", status:200, contentType:"text/html", location:null };
  });
  const verify = createOfferVerifier("میز و صندلی", new AbortController().signal);
  const hits = ["slow.ir","parscenter.com","fast.ir"].map(domain=>({domain, name:domain, source:"google", city:null, evidence:"فروشگاه"}));
  const live: string[] = [];
  try {
    const run = verify(hits, s => live.push(s.domain));
    await vi.waitFor(() => expect(live).toEqual(["fast.ir"]));
    release();
    expect((await run).map(h=>h.domain)).toEqual(["slow.ir","fast.ir"]);
    expect(get).toHaveBeenCalledTimes(2);
  } finally { release(); get.mockRestore(); }
});
