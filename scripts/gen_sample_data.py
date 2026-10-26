"""
ساخت داده‌های نمونهٔ فرانت (apps/web/src/lib/sample-data.ts) از اکسل‌های واقعی تهاتر.

این فقط تا فاز ۱ لازم است؛ بعد از آن ETL واقعی داده را در Postgres می‌ریزد و این فایل حذف می‌شود.
شماره تلفن‌ها ماسک می‌شوند تا شماره واقعی در باندل فرانت (که شرکت‌های گروه هم می‌بینند) نیاید.

اجرا:
  python3 -I scripts/gen_sample_data.py \
    "<لاگ تماس: شخصی - تهاتر - سنجش عملکرد روزانه.xlsx>" \
    "<گزارش_اول_اردیبهشت_تا_اخر_خرداد_1405.xlsx>" \
    "<گزارش 05-1405 امیرمحسنی.xlsx>" \
    apps/web/src/lib/sample-data.ts
"""
import datetime as dt
import json
import re
import statistics
import sys
from collections import defaultdict

import openpyxl

CALLS_XLSX, ORD_KHO_XLSX, MONTH05_XLSX, OUT = sys.argv[1:5]

FA = "۰۱۲۳۴۵۶۷۸۹"
fa = lambda s: re.sub(r"\d", lambda m: FA[int(m.group())], str(s))
TEHRAN = dt.timezone(dt.timedelta(hours=3, minutes=30))

# ---------- نام شرکت در گزارش‌ها ↔ دامنه در لاگ تماس ----------
NAME_TO_DOMAIN = {
    "قهوه ریو": "rio.coffee", "آریانا ماساژ": "arianamassage.com", "کاویان هم افزا": "kavianhamafza.com",
    "بار و بندیل": "baarobandil.shop", "خرید اکانت": "kharidaccount.ir", "دیجیتال رو": "digitalro.ir",
    "نقش پلیمر": "naghshpolymer.com", "آشپزون": "ashpazoon.com", "صدا استور": "sedastore.com",
    "سفیر اسپرت": "safirstores.com", "ایران کافی": "irancoffe.com", "دیاکو سورن": "diakosoren.com",
    "میکالند": "mikaland.ir", "ابزار برج": "abzarborj.com", "ماشینت": "mashinet.co", "چندسو": "chandsoo.com",
    "گسترش صدا": "gostaresh-seda.com", "الفبای سفر": "alefbatour.com", "تجهیز فود": "tajhizfood.com",
    "اصل تبریز": "asletabriz.com", "ربیع": "rabi.ir", "کافه ارز": "cafearz.com", "کارن پرینت": "karenprint.com",
    "استیل زرین": "steel-zarrin.com",
}
DOMAIN_TO_NAME = {v: k for k, v in NAME_TO_DOMAIN.items()}

# ---------- نیازهای نمونه: ذی‌نفع + محصول واقعی پرتکرار ----------
REQUESTS = [
    {"code": "BTR-1001", "title": "میکروفون و تجهیزات صوتی", "cat": "audio", "ben": "تریبون", "kw": ["میکروفون", "اسپیکر"]},
    {"code": "BTR-1002", "title": "اکانت هوش مصنوعی (ChatGPT / Cursor)", "cat": "it", "ben": "سایر نیازهای ایماژ", "kw": ["اکانت هوش مصنوعی", "هوش مصنوعی", "پرداخت دلاری"]},
    {"code": "BTR-1003", "title": "قهوه و دستگاه اسپرسوساز", "cat": "food", "ben": "سایر نیازهای ایماژ", "kw": ["قهوه", "اسپرسوساز", "کاپوچینو"]},
    {"code": "BTR-1004", "title": "ظروف پلاستیکی", "cat": "home", "ben": "آویشه", "kw": ["ظروف پلاستیکی"]},
    {"code": "BTR-1005", "title": "گرم‌خانه ۲۰۰ نفره و تجهیزات آشپزخانهٔ صنعتی", "cat": "home", "ben": "آویشه", "kw": ["گرم خانه", "تجهیزات آشپزخانه", "لوازم صنعتی آشپزخانه", "میز کار استیل"]},
    {"code": "BTR-1006", "title": "پمپ آب و مخزن", "cat": "building", "ben": "تهاتر شخصی", "kw": ["پمپ آب"]},
    {"code": "BTR-1007", "title": "تور خارجی", "cat": "travel", "ben": "تهاتر شخصی", "kw": ["تور خارجی"]},
    {"code": "BTR-1008", "title": "پارتیشن شیشه‌ای", "cat": "office", "ben": "سایر نیازهای ایماژ", "kw": ["پارتیشن شیشه ای"]},
    {"code": "BTR-1009", "title": "کیف و کوله", "cat": "print", "ben": "تریبون", "kw": ["کیف و کوله", "کوله", "کیف"]},
    {"code": "BTR-1010", "title": "شیرآلات", "cat": "building", "ben": "سایر نیازهای ایماژ", "kw": ["شیرآلات"]},
    {"code": "BTR-1011", "title": "روغن (مایحتاج آویشه)", "cat": "food", "ben": "آویشه", "kw": ["روغن", "روغن زیتون", "برنج و روغن"]},
]
SUPPLIERS_PER_REQUEST = 5

LOST_RULES = [
    (r"نقدی کار|فقط نقد|نقد کار", "فقط نقدی کار می‌کنند"),
    (r"تهاتر نمی|نمیتونه تهاتر|تمایلی|اوکی نبود|اوکی نبودند", "عدم تمایل به تهاتر"),
    (r"نیازی|به هیچ دردی|تبلیغات نمیخ|کار نمیکنن|کار نمیکرد|هزینه هم نمیکرد", "نیازی به تبلیغات ندارند"),
    (r"آمادگی مالی", "آمادگی مالی ندارند"),
    (r"کنسل", "پروژهٔ طرف مقابل لغو شد"),
]
DRAFT_RE = r"قرار شد براش کمپین ببندم|اوکی بود که تهاتر"
NEGOTIATING_RE = r"کمپین|جلسه|خبر میده|خبر میدیم|خبرش|بفرستم|لیست|آفر|قرار شد|تماس میگیرم|بررسی|چک کنم|نهایی"
NO_ANSWER_RE = r"پاسخگو نبود|خاموش|در دسترس نیست|رد تماس|جواب نداد|صدا نمیومد"

norm_site = lambda s: re.sub(r"^(https?://)?(www\.)?", "", str(s).strip().lower()).rstrip("/") if s else None


def jalali_to_date(s):
    """۱۴۰۵/۰۵/۰۹ → datetime ظهر تهران (تبدیل با الگوریتم استاندارد jalaali)."""
    jy, jm, jd = (int(x) for x in str(s).replace("-", "/").split("/"))
    jy += 1595
    days = -355668 + 365 * jy + (jy // 33) * 8 + ((jy % 33) + 3) // 4 + jd + ((jm - 1) * 31 if jm < 7 else (jm - 7) * 30 + 186)
    gy = 400 * (days // 146097); days %= 146097
    if days > 36524:
        days -= 1; gy += 100 * (days // 36524); days %= 36524
        if days >= 365: days += 1
    gy += 4 * (days // 1461); days %= 1461
    if days > 365:
        gy += (days - 1) // 365; days = (days - 1) % 365
    gd = days + 1
    months = [0, 31, 29 if (gy % 4 == 0 and gy % 100 != 0) or gy % 400 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    gm = 0
    while gm < 13 and gd > months[gm]:
        gd -= months[gm]; gm += 1
    return dt.datetime(gy, gm, gd, 12, 0, tzinfo=TEHRAN)


def pct_str(x):
    return fa(f"{x:g}")


def mask_phone(p):
    if p is None or isinstance(p, str):
        return None
    digits = "0" + str(int(p))
    return fa(digits[:4] + "•" * (len(digits) - 6) + digits[-2:])


# ---------- لاگ تماس ----------
wb = openpyxl.load_workbook(CALLS_XLSX, data_only=True, read_only=True)
calls = []
for r in wb["Call Logs"].iter_rows(min_row=2, values_only=True):
    if not r[4] or not r[1]:
        continue
    calls.append({
        "ben": r[0], "at": r[1].replace(tzinfo=TEHRAN), "owner": r[3], "site": norm_site(r[4]), "product": (r[5] or "").strip(),
        "contact": (r[6] or "").strip(), "phone": r[7], "note": (str(r[8]).strip() if r[8] else ""),
    })
calls.sort(key=lambda c: c["at"])
LAST_DATA = calls[-1]["at"]

# ---------- تهاترهای واقعی ----------
deals_real = []  # {name, date, amount, from_list, off_list, pct, goods, note, recipient, owner}
wb = openpyxl.load_workbook(ORD_KHO_XLSX, data_only=True, read_only=True)
for r in wb["هادی"].iter_rows(min_row=2, values_only=True):
    if not r[0] or not r[1]:
        continue
    amount = int(r[2])
    deals_real.append({"name": r[0].strip(), "date": jalali_to_date(r[1]), "amount": amount, "pct": round(100 * (r[5] or 0) / amount, 2),
                       "goods": (r[6] or "").strip(), "note": (r[7] or "").strip(), "owner": "hadi"})
for r in wb["ایلیا"].iter_rows(min_row=2, values_only=True):
    if not r[1] or not r[0]:
        continue
    deals_real.append({"name": r[1].strip(), "date": jalali_to_date(r[0]), "amount": int(r[2]), "pct": 0.0,
                       "goods": (r[8] or "").strip(), "note": (r[9] or "").strip(), "owner": "ilya"})
wb = openpyxl.load_workbook(MONTH05_XLSX, data_only=True, read_only=True)
for r in wb.worksheets[0].iter_rows(min_row=3, values_only=True):
    if not r[0] or not r[1]:
        continue
    # همهٔ شرکت‌های این گزارش در لاگ تماس هادی هستند؛ به احتمال زیاد «امیرمحسنی» نام خانوادگی هادی است
    deals_real.append({"name": r[0].strip(), "date": jalali_to_date(r[1]), "amount": int(r[2]), "pct": 0.0,
                       "goods": (r[6] or "").strip(), "note": (r[7] or "").strip(), "owner": "hadi"})

deals_by_domain = defaultdict(list)
for d in deals_real:
    dom = NAME_TO_DOMAIN.get(d["name"])
    if dom:
        deals_by_domain[dom].append(d)


def stage_of(site_calls):
    last = site_calls[-1]["note"]
    for pat, reason in LOST_RULES:
        hit = next((c for c in reversed(site_calls[-2:]) if re.search(pat, c["note"])), None)
        if hit:
            return "lost", (reason, hit["note"])
    if re.search(DRAFT_RE, last):
        return "draft", None
    answered = [c for c in site_calls if c["note"] and not re.search(NO_ANSWER_RE, c["note"])]
    if not answered:
        if len(site_calls) >= 4:
            return "lost", ("عدم پاسخ پس از پیگیری مکرر", f"{fa(len(site_calls))} تماس بی‌پاسخ")
        return ("queued" if len(site_calls) == 1 else "contacted"), None
    if re.search(NEGOTIATING_RE, last) or len(answered) >= 2:
        return "negotiating", None
    return "contacted", None


def iso(d):
    return d.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")


companies, requests, deals = {}, [], []
cat_amounts = defaultdict(list)
for d in deals_real:
    for rq in REQUESTS:
        dom = NAME_TO_DOMAIN.get(d["name"])
        if dom and any(any(k in c["product"] for k in rq["kw"]) for c in calls if c["site"] == dom):
            cat_amounts[rq["cat"]].append(d["amount"])

for rq in REQUESTS:
    rq_calls = [c for c in calls if any(k in c["product"] for k in rq["kw"])]
    by_site = defaultdict(list)
    for c in rq_calls:
        by_site[c["site"]].append(c)
    # تأمین‌کننده‌هایی که تهاتر واقعی داشتند اول، بعد پرتماس‌ترین‌ها
    sites = sorted(by_site, key=lambda s: (s not in deals_by_domain, -len(by_site[s]), s))[:SUPPLIERS_PER_REQUEST]
    # یک نمونهٔ واقعی ردشده هم بیاید تا دلایل شکست واقعی دیده شود
    refused = [s for s in by_site if s not in sites and s not in deals_by_domain
               and any(re.search(pat, c["note"]) for pat, _ in LOST_RULES for c in by_site[s][-2:])]
    sites += refused[:1]
    won_amounts = [d["amount"] for s in sites for d in deals_by_domain.get(s, [])]
    median_cat = int(statistics.median(cat_amounts[rq["cat"]])) if cat_amounts[rq["cat"]] else 40_000_000
    needed = sum(won_amounts) if won_amounts else median_cat
    first, last = rq_calls[0]["at"], rq_calls[-1]["at"]
    req_id = "r" + rq["code"][-4:]
    requests.append({
        "id": req_id, "code": rq["code"], "title": rq["title"], "cat": rq["cat"],
        "qty": "ذی‌نفع: " + rq["ben"],
        "neededValue": needed, "offeredValue": needed, "deadlineDays": 30,
        "priority": "urgent" if (LAST_DATA - last).days <= 30 else "normal", "crmMatch": True,
        "note": f"از لاگ واقعی تماس: {fa(len(rq_calls))} تماس با {fa(len(by_site))} تأمین‌کننده.",
        "createdAt": iso(first),
    })

    for s in sites:
        sc = by_site[s]
        real = deals_by_domain.get(s, [])
        cid = "s-" + re.sub(r"[^a-z0-9]+", "-", s).strip("-")
        if cid not in companies:
            all_site_calls = [c for c in calls if c["site"] == s]
            answered = [c for c in all_site_calls if c["note"] and not re.search(NO_ANSWER_RE, c["note"])]
            phone = next((mask_phone(c["phone"]) for c in all_site_calls if mask_phone(c["phone"])), None)
            products = list(dict.fromkeys(c["product"] for c in all_site_calls if c["product"]))[:3]
            if real:
                top = max(real, key=lambda d: d["amount"])
                crm, note = "customer", f"{fa(len(real))} تهاتر ثبت‌شده — بزرگ‌ترین: {top['goods'] or '—'} ({fa(f'{top['amount']:,}')} تومان)"
            else:
                crm = "old_lead" if (LAST_DATA - all_site_calls[0]["at"]).days > 60 else "none"
                note = f"{fa(len(all_site_calls))} تماس از لاگ — آخرین: {all_site_calls[-1]['note'] or 'بدون یادداشت'}"
            companies[cid] = {
                "id": cid, "name": DOMAIN_TO_NAME.get(s, s), "cat": rq["cat"], "city": "نامشخص",
                "goods": "، ".join(products) or rq["title"], "phone": phone or "ثبت نشده", "site": s,
                "phoneVerified": bool(phone), "crm": crm, "crmNote": note,
                "estValue": max((d["amount"] for d in real), default=median_cat),
                "reach": max(1, round(10 * len(answered) / len(all_site_calls))),
            }

        acts = [{
            "id": f"a{len(deals)}-{i}", "type": "call", "by": "hadi", "date": iso(c["at"]),
            "text": f"تماس با {c['contact'] if c['contact'] not in ('', '-') else 'مسئول'} — {c['note'] or 'بدون یادداشت'}",
        } for i, c in enumerate(sc[-6:])]
        deal = {
            "id": f"d{len(deals) + 1}", "companyId": cid, "requestId": req_id, "value": companies[cid]["estValue"],
            "score": 0, "owner": "hadi", "callCount": len(sc), "createdAt": iso(sc[0]["at"]),
        }
        if real:
            d = max(real, key=lambda x: x["date"])
            deal.update(stage="won", value=d["amount"], owner=d["owner"], nextFollowUp=None,
                        winInfo={"value": d["amount"], "commissionPct": d["pct"], "note": " — ".join(x for x in (d["goods"], d["note"]) if x)})
            acts.append({"id": f"a{len(deals)}-w", "type": "win", "by": d["owner"], "date": iso(d["date"]),
                         "text": f"توافق ثبت شد — {fa(f'{d['amount']:,}')} تومان، کمیسیون {pct_str(d['pct'])}٪"})
        else:
            stage, reason = stage_of(sc)
            deal.update(stage=stage, nextFollowUp=None if stage == "lost" else iso(sc[-1]["at"] + dt.timedelta(days=2)))
            if reason:
                reason, why = reason
                deal["loseInfo"] = {"reason": reason, "note": why}
                acts.append({"id": f"a{len(deals)}-l", "type": "lose", "by": "hadi", "date": iso(sc[-1]["at"]), "text": f"شکست — دلیل: {reason}"})
        deal["activities"] = sorted(acts, key=lambda a: a["date"], reverse=True)
        deals.append(deal)

top_products = [p for p, _ in sorted(
    ((p, sum(1 for c in calls if c["product"] == p)) for p in {c["product"] for c in calls if c["product"]}),
    key=lambda x: -x[1])[:16]]

js = lambda o: json.dumps(o, ensure_ascii=False, indent=2)
with open(OUT, "w", encoding="utf-8") as f:
    f.write(f"""/* فایل تولیدی — دستی ویرایش نشود. منبع: scripts/gen_sample_data.py روی اکسل‌های واقعی تهاتر
 * (لاگ تماس تا {fa(LAST_DATA.date())}، گزارش اردیبهشت–خرداد و مرداد ۱۴۰۵). شماره تلفن‌ها ماسک شده‌اند. */
import type {{ Activity, BarterRequest, Company, Deal }} from "./data";

type RawRequest = Omit<BarterRequest, "createdAt"> & {{ createdAt: string }};
type RawActivity = Omit<Activity, "date"> & {{ date: string }};
type RawDeal = Omit<Deal, "createdAt" | "nextFollowUp" | "activities"> & {{
  createdAt: string; nextFollowUp: string | null; activities: RawActivity[];
}};

export const SAMPLE_COMPANIES: Company[] = {js(list(companies.values()))};

const RAW_REQUESTS: RawRequest[] = {js(requests)};

const RAW_DEALS: RawDeal[] = {js(deals)};

export const SAMPLE_TITLE_SUGGESTIONS: string[] = {js(top_products)};

export const SAMPLE_REQUESTS: BarterRequest[] = RAW_REQUESTS.map((r) => ({{ ...r, createdAt: new Date(r.createdAt) }}));

export const SAMPLE_DEALS: Deal[] = RAW_DEALS.map((d) => ({{
  ...d,
  createdAt: new Date(d.createdAt),
  nextFollowUp: d.nextFollowUp ? new Date(d.nextFollowUp) : null,
  activities: d.activities.map((a) => ({{ ...a, date: new Date(a.date) }})),
}}));
""")
print(f"companies={len(companies)} requests={len(requests)} deals={len(deals)} "
      f"won={sum(d['stage'] == 'won' for d in deals)} lost={sum(d['stage'] == 'lost' for d in deals)} last_call={LAST_DATA.date()}")
