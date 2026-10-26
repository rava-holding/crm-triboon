/* فایل تولیدی — دستی ویرایش نشود. منبع: scripts/gen_sample_data.py روی اکسل‌های واقعی تهاتر
 * (لاگ تماس تا ۲۰۲۶-۱۰-۲۰، گزارش اردیبهشت–خرداد و مرداد ۱۴۰۵). شماره تلفن‌ها ماسک شده‌اند. */
import type { Activity, BarterRequest, Company, Deal } from "./data";

type RawRequest = Omit<BarterRequest, "createdAt"> & { createdAt: string };
type RawActivity = Omit<Activity, "date"> & { date: string };
type RawDeal = Omit<Deal, "createdAt" | "nextFollowUp" | "activities"> & {
  createdAt: string; nextFollowUp: string | null; activities: RawActivity[];
};

export const SAMPLE_COMPANIES: Company[] = [
  {
    "id": "s-gostaresh-seda-com",
    "name": "گسترش صدا",
    "cat": "audio",
    "city": "نامشخص",
    "goods": "میکروفون",
    "phone": "۰۵۱۳•••••۱۰",
    "site": "gostaresh-seda.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: دو تا میکروفون Lark M2 Combo (۳۳,۶۰۰,۰۰۰ تومان)",
    "estValue": 33600000,
    "reach": 7
  },
  {
    "id": "s-sedastore-com",
    "name": "صدا استور",
    "cat": "audio",
    "city": "نامشخص",
    "goods": "میکروفون، میکروفون و پایه میکروفون",
    "phone": "۰۹۱۲•••••۶۶",
    "site": "sedastore.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: 5 عدد میکروفون و یک پایه میکروفون (۶۸,۹۵۰,۰۰۰ تومان)",
    "estValue": 68950000,
    "reach": 7
  },
  {
    "id": "s-avazac-com",
    "name": "avazac.com",
    "cat": "audio",
    "city": "نامشخص",
    "goods": "میکروفون",
    "phone": "۰۹۱۲•••••۲۴",
    "site": "avazac.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۳۳ تماس از لاگ — آخرین: یه خانمی برداشت گفت جلسه س تماس میگیره",
    "estValue": 51275000,
    "reach": 5
  },
  {
    "id": "s-tehranmelody-com",
    "name": "tehranmelody.com",
    "cat": "audio",
    "city": "نامشخص",
    "goods": "میکروفون، وجه نقد",
    "phone": "۰۹۳۹•••••۸۲",
    "site": "tehranmelody.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۲ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 51275000,
    "reach": 8
  },
  {
    "id": "s-maclink-ir",
    "name": "maclink.ir",
    "cat": "audio",
    "city": "نامشخص",
    "goods": "میکروفون",
    "phone": "۰۹۱۲•••••۹۴",
    "site": "maclink.ir",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۶ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 51275000,
    "reach": 2
  },
  {
    "id": "s-kharidche-com",
    "name": "kharidche.com",
    "cat": "audio",
    "city": "نامشخص",
    "goods": "میکروفون",
    "phone": "۰۹۱۷•••••۶۱",
    "site": "kharidche.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱ تماس از لاگ — آخرین: گفت خودش تامین کننده داره و نمیتونه تهاتر انجام بده روی کالاهایی که ارائه میده. صدا استور رو معرفی کرد بهم",
    "estValue": 51275000,
    "reach": 10
  },
  {
    "id": "s-kharidaccount-ir",
    "name": "خرید اکانت",
    "cat": "it",
    "city": "نامشخص",
    "goods": "اکانت هوش مصنوعی",
    "phone": "۰۹۹۳•••••۳۴",
    "site": "kharidaccount.ir",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۳ تهاتر ثبت‌شده — بزرگ‌ترین: 20 دلار API برای نمناک (۵,۱۵۰,۰۰۰ تومان)",
    "estValue": 5150000,
    "reach": 4
  },
  {
    "id": "s-cafearz-com",
    "name": "کافه ارز",
    "cat": "it",
    "city": "نامشخص",
    "goods": "هوش مصنوعی",
    "phone": "۰۹۰۵•••••۷۲",
    "site": "cafearz.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: اکانت ChatGPT متینه (۱۹,۵۹۷,۵۰۰ تومان)",
    "estValue": 19597500,
    "reach": 7
  },
  {
    "id": "s-digitalro-ir",
    "name": "دیجیتال رو",
    "cat": "it",
    "city": "نامشخص",
    "goods": "اکانت هوش مصنوعی، اکانت کرسر",
    "phone": "۰۹۳۸•••••۷۷",
    "site": "digitalro.ir",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۴ تهاتر ثبت‌شده — بزرگ‌ترین: دو اکانت کرسر طلاجات و فنی (۱۲,۷۹۸,۰۰۰ تومان)",
    "estValue": 12798000,
    "reach": 8
  },
  {
    "id": "s-hooshbaz-com",
    "name": "hooshbaz.com",
    "cat": "it",
    "city": "نامشخص",
    "goods": "اکانت هوش مصنوعی",
    "phone": "۰۹۱۳•••••۹۷",
    "site": "hooshbaz.com",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۹ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 4789500,
    "reach": 2
  },
  {
    "id": "s-trapay-net",
    "name": "trapay.net",
    "cat": "it",
    "city": "نامشخص",
    "goods": "پرداخت دلاری، اکانت هوش مصنوعی",
    "phone": "۰۹۱۷•••••۸۶",
    "site": "trapay.net",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۸ تماس از لاگ — آخرین: خیلی راجع به لیست و این که نمیخواد زودتر اعتبار بده دغدغه داشت. قرار شد اول اون کمپین ببنده بعد ما اکانت بگیریم ازش. راجع به سوشال و تیم اجراییش هم ازم پرسید. گفتم سوشال یه سری رسانه ها رو میتونم بهش بدم ولی",
    "estValue": 4789500,
    "reach": 5
  },
  {
    "id": "s-safirpayment-com",
    "name": "safirpayment.com",
    "cat": "it",
    "city": "نامشخص",
    "goods": "پرداخت دلاری",
    "phone": "۰۹۱۲•••••۳۵",
    "site": "safirpayment.com",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۱ تماس از لاگ — آخرین: پروژه شون کلا کنسل شده.",
    "estValue": 4789500,
    "reach": 10
  },
  {
    "id": "s-rio-coffee",
    "name": "قهوه ریو",
    "cat": "food",
    "city": "نامشخص",
    "goods": "قهوه، قهوه ریو",
    "phone": "۰۹۱۲•••••۰۰",
    "site": "rio.coffee",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۲ تهاتر ثبت‌شده — بزرگ‌ترین: قهوه (۷۸,۸۰۰,۰۰۰ تومان)",
    "estValue": 78800000,
    "reach": 7
  },
  {
    "id": "s-irancoffe-com",
    "name": "ایران کافی",
    "cat": "food",
    "city": "نامشخص",
    "goods": "اسپرسوساز، قهوه ساز و آسیاب",
    "phone": "۰۹۱۲•••••۳۸",
    "site": "irancoffe.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: قهوه ساز آرزو (۸۸,۰۰۰,۰۰۰ تومان)",
    "estValue": 88000000,
    "reach": 2
  },
  {
    "id": "s-elikala-com",
    "name": "elikala.com",
    "cat": "food",
    "city": "نامشخص",
    "goods": "اسپرسوساز",
    "phone": "۰۹۱۲•••••۷۷",
    "site": "elikala.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۶ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 78800000,
    "reach": 7
  },
  {
    "id": "s-takkalaban-com",
    "name": "takkalaban.com",
    "cat": "food",
    "city": "نامشخص",
    "goods": "اسپرسوساز",
    "phone": "۰۹۱۲•••••۸۳",
    "site": "takkalaban.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۴ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 78800000,
    "reach": 5
  },
  {
    "id": "s-delonghi-ir-com",
    "name": "delonghi-ir.com",
    "cat": "food",
    "city": "نامشخص",
    "goods": "اسپرسوساز",
    "phone": "۰۲۱۱•۵۳",
    "site": "delonghi-ir.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 78800000,
    "reach": 5
  },
  {
    "id": "s-kalakadehhendijan-com",
    "name": "kalakadehhendijan.com",
    "cat": "food",
    "city": "نامشخص",
    "goods": "اسپرسوساز",
    "phone": "۰۹۱۶•••••۰۹",
    "site": "kalakadehhendijan.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲ تماس از لاگ — آخرین: گفت الان چون رپورتاژهاش رو گرفته نیازی نداره گفتم بعدا هم میتونم باهاش تهاتر انجام بدم و میتونه باهام تماس بگیره",
    "estValue": 78800000,
    "reach": 10
  },
  {
    "id": "s-diakosoren-com",
    "name": "دیاکو سورن",
    "cat": "home",
    "city": "نامشخص",
    "goods": "ظروف پلاستیکی",
    "phone": "۰۹۱۲•••••۶۲",
    "site": "diakosoren.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: ظروف پلاستیکی (۱۰۱,۴۵۴,۰۰۰ تومان)",
    "estValue": 101454000,
    "reach": 9
  },
  {
    "id": "s-yekpack-ir",
    "name": "yekpack.ir",
    "cat": "home",
    "city": "نامشخص",
    "goods": "ظروف پلاستیکی",
    "phone": "۰۹۰۰•••••۳۰",
    "site": "yekpack.ir",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲۱ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 101454000,
    "reach": 3
  },
  {
    "id": "s-farzansupply-com",
    "name": "farzansupply.com",
    "cat": "home",
    "city": "نامشخص",
    "goods": "ظروف پلاستیکی",
    "phone": "۰۹۱۴•••••۰۲",
    "site": "farzansupply.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۲ تماس از لاگ — آخرین: همچنان درگیر هاستشون بودن",
    "estValue": 101454000,
    "reach": 8
  },
  {
    "id": "s-oil20-ir",
    "name": "oil20.ir",
    "cat": "home",
    "city": "نامشخص",
    "goods": "روغن و ظروف پلاستیکی",
    "phone": "۰۹۱۲•••••۸۱",
    "site": "oil20.ir",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۹ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 101454000,
    "reach": 2
  },
  {
    "id": "s-plasta-ir",
    "name": "plasta.ir",
    "cat": "home",
    "city": "نامشخص",
    "goods": "ظروف پلاستیکی",
    "phone": "۰۹۳۳•••••۳۶",
    "site": "plasta.ir",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۸ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 101454000,
    "reach": 4
  },
  {
    "id": "s-oldoz-homeshop-ir",
    "name": "oldoz-homeshop.ir",
    "cat": "home",
    "city": "نامشخص",
    "goods": "ظروف پلاستیکی",
    "phone": "۰۹۱۲•••••۲۷",
    "site": "oldoz-homeshop.ir",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 101454000,
    "reach": 5
  },
  {
    "id": "s-tajhizfood-com",
    "name": "تجهیز فود",
    "cat": "home",
    "city": "نامشخص",
    "goods": "گرم خانه 200 نفره، دستگاه گرم خانه 200 نفره، وجه نقد",
    "phone": "۰۹۳۶•••••۴۲",
    "site": "tajhizfood.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: گرم خانه 200 نفره (۲۳۰,۰۰۰,۰۰۰ تومان)",
    "estValue": 230000000,
    "reach": 7
  },
  {
    "id": "s-steel-zarrin-com",
    "name": "استیل زرین",
    "cat": "home",
    "city": "نامشخص",
    "goods": "میز کار استیل",
    "phone": "۰۹۱۹•••••۵۱",
    "site": "steel-zarrin.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: میز کار دو طبقه (۲۴,۸۰۰,۰۰۰ تومان)",
    "estValue": 24800000,
    "reach": 10
  },
  {
    "id": "s-ariatajhizat-com",
    "name": "ariatajhizat.com",
    "cat": "home",
    "city": "نامشخص",
    "goods": "تجهیزات آشپزخانه",
    "phone": "۰۹۳۸•••••۲۷",
    "site": "ariatajhizat.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۴ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 101454000,
    "reach": 2
  },
  {
    "id": "s-kalalite-com",
    "name": "kalalite.com",
    "cat": "home",
    "city": "نامشخص",
    "goods": "گرم خانه 200 نفره",
    "phone": "۰۲۱۹•••••۲۴",
    "site": "kalalite.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲ تماس از لاگ — آخرین: بدون یادداشت",
    "estValue": 101454000,
    "reach": 5
  },
  {
    "id": "s-alborztajhiz-com",
    "name": "alborztajhiz.com",
    "cat": "home",
    "city": "نامشخص",
    "goods": "لوازم صنعتی آشپزخانه، دستگاه خرد کن",
    "phone": "۰۹۱۲•••••۱۵",
    "site": "alborztajhiz.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 101454000,
    "reach": 1
  },
  {
    "id": "s-abzarborj-com",
    "name": "ابزار برج",
    "cat": "building",
    "city": "نامشخص",
    "goods": "پمپ آب، پمپ و مخزن",
    "phone": "۰۹۳۳•••••۳۴",
    "site": "abzarborj.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: یک مخزن و یک پمپ  به مهدی فروخته شده (۳۵,۸۰۰,۰۰۰ تومان)",
    "estValue": 35800000,
    "reach": 8
  },
  {
    "id": "s-avinpump-com",
    "name": "avinpump.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "پمپ آب، پمپ",
    "phone": "۰۹۱۲•••••۵۳",
    "site": "avinpump.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۱ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 35800000,
    "reach": 5
  },
  {
    "id": "s-etesalonline-com",
    "name": "etesalonline.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "پمپ آب، تصفیه آب",
    "phone": "۰۹۳۳•••••۲۰",
    "site": "etesalonline.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۲ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 35800000,
    "reach": 6
  },
  {
    "id": "s-parsaradshop-com",
    "name": "parsaradshop.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "پمپ آب",
    "phone": "۰۹۳۸•••••۳۸",
    "site": "parsaradshop.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۸ تماس از لاگ — آخرین: صدا نمیرفت.",
    "estValue": 35800000,
    "reach": 5
  },
  {
    "id": "s-sayalmarket-com",
    "name": "sayalmarket.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "پمپ آب، مخزن آب، تصفیه آب",
    "phone": "۰۹۹۹•••••۴۴",
    "site": "sayalmarket.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۵ تماس از لاگ — آخرین: پیگیری کردم که آیا تونسته کمپین ببنده",
    "estValue": 35800000,
    "reach": 8
  },
  {
    "id": "s-pumpkar-co",
    "name": "pumpkar.co",
    "cat": "building",
    "city": "نامشخص",
    "goods": "پمپ آب",
    "phone": "۰۹۱۲•••••۷۸",
    "site": "pumpkar.co",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲ تماس از لاگ — آخرین: آدم منعطفی بود ولی مجموعه شون به فنا رفته بود و نیروهاشون رو تعدیل کرده بودن و در حال حاضر هم روی سایتشون کار نمیکردن",
    "estValue": 35800000,
    "reach": 10
  },
  {
    "id": "s-alefbatour-com",
    "name": "الفبای سفر",
    "cat": "travel",
    "city": "نامشخص",
    "goods": "تور خارجی",
    "phone": "۰۹۱۲•••••۷۸",
    "site": "alefbatour.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: تور خارجی امیررضا (۳۵۰,۷۳۸,۰۰۰ تومان)",
    "estValue": 350738000,
    "reach": 5
  },
  {
    "id": "s-haftvadi-net",
    "name": "haftvadi.net",
    "cat": "travel",
    "city": "نامشخص",
    "goods": "تور خارجی",
    "phone": "۰۹۱۲•••••۸۸",
    "site": "haftvadi.net",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۴ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 350738000,
    "reach": 4
  },
  {
    "id": "s-rgairan-com",
    "name": "rgairan.com",
    "cat": "travel",
    "city": "نامشخص",
    "goods": "تور خارجی",
    "phone": "۰۲۱۴••۰۹",
    "site": "rgairan.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۱ تماس از لاگ — آخرین: گفت فعلا نمیخوان هیچ بودجه ای روی تبلیغاتشون بذارن.",
    "estValue": 350738000,
    "reach": 9
  },
  {
    "id": "s-3click-com",
    "name": "3click.com",
    "cat": "travel",
    "city": "نامشخص",
    "goods": "تور خارجی",
    "phone": "۰۹۹۲•••••۶۰",
    "site": "3click.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۷ تماس از لاگ — آخرین: بحث تبلیغاتش رو بسته. گفت خیلی دوست داریم که بتونیم باهاتون تهاتر داشته باشیم ولی",
    "estValue": 350738000,
    "reach": 3
  },
  {
    "id": "s-asemanhaftom-ir",
    "name": "asemanhaftom.ir",
    "cat": "travel",
    "city": "نامشخص",
    "goods": "تور خارجی",
    "phone": "۰۹۱۰•••••۳۳",
    "site": "asemanhaftom.ir",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۵ تماس از لاگ — آخرین: گفت سعی میکنه در مورد اون اعتبار بهم تا شب خبر بده",
    "estValue": 350738000,
    "reach": 4
  },
  {
    "id": "s-winbest-ir",
    "name": "winbest.ir",
    "cat": "office",
    "city": "نامشخص",
    "goods": "پارتیشن شیشه ای",
    "phone": "۰۹۱۲•••••۴۷",
    "site": "winbest.ir",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۱۰ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 40000000,
    "reach": 5
  },
  {
    "id": "s-nama-design",
    "name": "nama.design",
    "cat": "office",
    "city": "نامشخص",
    "goods": "پارتیشن شیشه ای",
    "phone": "۰۹۳۶•••••۷۲",
    "site": "nama.design",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۹ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 40000000,
    "reach": 3
  },
  {
    "id": "s-anilchoob-com",
    "name": "anilchoob.com",
    "cat": "office",
    "city": "نامشخص",
    "goods": "پارتیشن شیشه ای",
    "phone": "۰۹۱۲•••••۹۸",
    "site": "anilchoob.com",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۳ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 40000000,
    "reach": 7
  },
  {
    "id": "s-dorsanco-com",
    "name": "dorsanco.com",
    "cat": "office",
    "city": "نامشخص",
    "goods": "پارتیشن شیشه ای",
    "phone": "۰۹۳۵•••••۴۵",
    "site": "dorsanco.com",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۳ تماس از لاگ — آخرین: گفت سر جلسه س و باهام تماس میگیره.",
    "estValue": 40000000,
    "reach": 7
  },
  {
    "id": "s-taradis-net",
    "name": "taradis.net",
    "cat": "office",
    "city": "نامشخص",
    "goods": "پنجره دو جداره، وجه نقد، پارتیشن شیشه ای",
    "phone": "۰۹۹۸•••••۱۸",
    "site": "taradis.net",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۵ تماس از لاگ — آخرین: کانکس هم کار نمیکنه.",
    "estValue": 40000000,
    "reach": 7
  },
  {
    "id": "s-tetraglass-net",
    "name": "tetraglass.net",
    "cat": "office",
    "city": "نامشخص",
    "goods": "پارتیشن شیشه ای",
    "phone": "۰۹۱۲•••••۲۱",
    "site": "tetraglass.net",
    "phoneVerified": true,
    "crm": "none",
    "crmNote": "۲ تماس از لاگ — آخرین: عددش تقریبا 840 تومن در میومد. مایل به تهاتر نبود. قرار شد خبر تایید تهاتر رو بهم بده.",
    "estValue": 40000000,
    "reach": 10
  },
  {
    "id": "s-baarobandil-shop",
    "name": "بار و بندیل",
    "cat": "print",
    "city": "نامشخص",
    "goods": "کیف و کوله",
    "phone": "۰۹۱۲•••••۴۸",
    "site": "baarobandil.shop",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۱ تهاتر ثبت‌شده — بزرگ‌ترین: دو عدد کوله (۸,۹۰۰,۰۰۰ تومان)",
    "estValue": 8900000,
    "reach": 10
  },
  {
    "id": "s-mikaland-ir",
    "name": "میکالند",
    "cat": "print",
    "city": "نامشخص",
    "goods": "کوله",
    "phone": "۰۹۳۸•••••۲۲",
    "site": "mikaland.ir",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۴ تهاتر ثبت‌شده — بزرگ‌ترین: دو عدد کیف بنج (۱۷,۰۷۰,۰۰۰ تومان)",
    "estValue": 17070000,
    "reach": 6
  },
  {
    "id": "s-bangebrand-com",
    "name": "bangebrand.com",
    "cat": "print",
    "city": "نامشخص",
    "goods": "کیف و کوله",
    "phone": "۰۹۹۲•••••۶۸",
    "site": "bangebrand.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۵ تماس از لاگ — آخرین: گفت چه جنسی میخوای / منم گفتم سر رسانه با آقای قوامی میبندم /",
    "estValue": 7560000,
    "reach": 8
  },
  {
    "id": "s-arian-carpetland-com",
    "name": "arian-carpetland.com",
    "cat": "print",
    "city": "نامشخص",
    "goods": "کف پوش، کیف و کوله",
    "phone": "۰۹۱۲•••••۰۲",
    "site": "arian-carpetland.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۳ تماس از لاگ — آخرین: نمیتونست صحبت کنه قرار شد بعدا باهاش تماس بگیریم.",
    "estValue": 7560000,
    "reach": 10
  },
  {
    "id": "s-atosakala-com",
    "name": "atosakala.com",
    "cat": "print",
    "city": "نامشخص",
    "goods": "کیف و کوله",
    "phone": "۰۹۳۸•••••۲۱",
    "site": "atosakala.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱ تماس از لاگ — آخرین: رد تماس داد.",
    "estValue": 7560000,
    "reach": 1
  },
  {
    "id": "s-kavianhamafza-com",
    "name": "کاویان هم افزا",
    "cat": "building",
    "city": "نامشخص",
    "goods": "شیرآلات",
    "phone": "۰۹۱۲•••••۶۰",
    "site": "kavianhamafza.com",
    "phoneVerified": true,
    "crm": "customer",
    "crmNote": "۲ تهاتر ثبت‌شده — بزرگ‌ترین: یک دست شیرآلات به عرفان فروخته شده (۳۶,۲۴۴,۰۰۰ تومان)",
    "estValue": 36244000,
    "reach": 9
  },
  {
    "id": "s-pakhshetehran-com",
    "name": "pakhshetehran.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "شیرآلات",
    "phone": "۰۹۱۲•••••۳۶",
    "site": "pakhshetehran.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۴ تماس از لاگ — آخرین: قرار شد براش تلگرام بفرستم. میگفت وضع کسب و کار طوری نیست که بتونه خیلی خرج کنه ولی بفرست با آقای کمالی صحبت میکنم",
    "estValue": 35800000,
    "reach": 8
  },
  {
    "id": "s-digitarrah-com",
    "name": "digitarrah.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "شیرآلات",
    "phone": "۰۹۱۲•••••۷۳",
    "site": "digitarrah.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۳ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 35800000,
    "reach": 7
  },
  {
    "id": "s-luxshir-com",
    "name": "luxshir.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "شیرآلات",
    "phone": "۰۹۱۲•••••۶۲",
    "site": "luxshir.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۲ تماس از لاگ — آخرین: پاسخگو نبودند.",
    "estValue": 35800000,
    "reach": 5
  },
  {
    "id": "s-aratile-com",
    "name": "aratile.com",
    "cat": "building",
    "city": "نامشخص",
    "goods": "شیرآلات",
    "phone": "۰۹۱۴•••••۹۸",
    "site": "aratile.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱ تماس از لاگ — آخرین: قرار شد براشون پروپوزال ارسال کنیم.",
    "estValue": 35800000,
    "reach": 10
  },
  {
    "id": "s-asfood-co",
    "name": "asfood.co",
    "cat": "food",
    "city": "نامشخص",
    "goods": "روغن",
    "phone": "۰۹۱۲•••••۶۶",
    "site": "asfood.co",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۰ تماس از لاگ — آخرین: باز گفت من جای بدی هستم باهات تماس میگیرم",
    "estValue": 78800000,
    "reach": 4
  },
  {
    "id": "s-topgolden-co",
    "name": "topgolden.co",
    "cat": "food",
    "city": "نامشخص",
    "goods": "روغن",
    "phone": "۰۹۲۰•••••۱۶",
    "site": "topgolden.co",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۱۰ تماس از لاگ — آخرین: بهش تا 30 مهر فرصت دادم",
    "estValue": 78800000,
    "reach": 9
  },
  {
    "id": "s-feediico-com",
    "name": "feediico.com",
    "cat": "food",
    "city": "نامشخص",
    "goods": "روغن",
    "phone": "۰۹۱۲•••••۸۱",
    "site": "feediico.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۸ تماس از لاگ — آخرین: گفت جلسه س گفت خبر میده",
    "estValue": 78800000,
    "reach": 5
  },
  {
    "id": "s-tabiatsabz-ir",
    "name": "tabiatsabz.ir",
    "cat": "food",
    "city": "نامشخص",
    "goods": "برنج و روغن و ...، برنج و روغن",
    "phone": "۰۹۱۲•••••۰۲",
    "site": "tabiatsabz.ir",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۸ تماس از لاگ — آخرین: درگیر لانچ محصول هستن",
    "estValue": 78800000,
    "reach": 6
  },
  {
    "id": "s-borooje-com",
    "name": "borooje.com",
    "cat": "food",
    "city": "نامشخص",
    "goods": "روغن",
    "phone": "۰۹۱۵•••••۸۸",
    "site": "borooje.com",
    "phoneVerified": true,
    "crm": "old_lead",
    "crmNote": "۴ تماس از لاگ — آخرین: گفت ماکسیمم 20 تومن میتونم بهش گفتم مدیرم میگه اگه بخوایم غیرنقدی کار کنیم مینیمم 100 تومن میتونیم کار کنیم.",
    "estValue": 78800000,
    "reach": 8
  }
];

const RAW_REQUESTS: RawRequest[] = [
  {
    "id": "r1001",
    "code": "BTR-1001",
    "title": "میکروفون و تجهیزات صوتی",
    "cat": "audio",
    "qty": "ذی‌نفع: تریبون",
    "neededValue": 102550000,
    "offeredValue": 102550000,
    "deadlineDays": 30,
    "priority": "normal",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۲۱۰ تماس با ۶۶ تأمین‌کننده.",
    "createdAt": "2026-05-25T12:57:53.692000Z"
  },
  {
    "id": "r1002",
    "code": "BTR-1002",
    "title": "اکانت هوش مصنوعی (ChatGPT / Cursor)",
    "cat": "it",
    "qty": "ذی‌نفع: سایر نیازهای ایماژ",
    "neededValue": 63221500,
    "offeredValue": 63221500,
    "deadlineDays": 30,
    "priority": "urgent",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۹۶ تماس با ۲۸ تأمین‌کننده.",
    "createdAt": "2026-05-25T12:01:44.437000Z"
  },
  {
    "id": "r1003",
    "code": "BTR-1003",
    "title": "قهوه و دستگاه اسپرسوساز",
    "cat": "food",
    "qty": "ذی‌نفع: سایر نیازهای ایماژ",
    "neededValue": 227800000,
    "offeredValue": 227800000,
    "deadlineDays": 30,
    "priority": "normal",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۶۶ تماس با ۲۴ تأمین‌کننده.",
    "createdAt": "2026-05-24T07:54:06.805000Z"
  },
  {
    "id": "r1004",
    "code": "BTR-1004",
    "title": "ظروف پلاستیکی",
    "cat": "home",
    "qty": "ذی‌نفع: آویشه",
    "neededValue": 101454000,
    "offeredValue": 101454000,
    "deadlineDays": 30,
    "priority": "urgent",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۸۵ تماس با ۱۸ تأمین‌کننده.",
    "createdAt": "2026-04-20T12:17:04.327000Z"
  },
  {
    "id": "r1005",
    "code": "BTR-1005",
    "title": "گرم‌خانه ۲۰۰ نفره و تجهیزات آشپزخانهٔ صنعتی",
    "cat": "home",
    "qty": "ذی‌نفع: آویشه",
    "neededValue": 254800000,
    "offeredValue": 254800000,
    "deadlineDays": 30,
    "priority": "urgent",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۲۲ تماس با ۸ تأمین‌کننده.",
    "createdAt": "2026-07-13T12:35:28.618000Z"
  },
  {
    "id": "r1006",
    "code": "BTR-1006",
    "title": "پمپ آب و مخزن",
    "cat": "building",
    "qty": "ذی‌نفع: تهاتر شخصی",
    "neededValue": 35800000,
    "offeredValue": 35800000,
    "deadlineDays": 30,
    "priority": "urgent",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۷۱ تماس با ۲۵ تأمین‌کننده.",
    "createdAt": "2026-06-06T14:13:38.003000Z"
  },
  {
    "id": "r1007",
    "code": "BTR-1007",
    "title": "تور خارجی",
    "cat": "travel",
    "qty": "ذی‌نفع: تهاتر شخصی",
    "neededValue": 350738000,
    "offeredValue": 350738000,
    "deadlineDays": 30,
    "priority": "urgent",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۵۲ تماس با ۷ تأمین‌کننده.",
    "createdAt": "2026-06-29T10:01:59.423000Z"
  },
  {
    "id": "r1008",
    "code": "BTR-1008",
    "title": "پارتیشن شیشه‌ای",
    "cat": "office",
    "qty": "ذی‌نفع: سایر نیازهای ایماژ",
    "neededValue": 40000000,
    "offeredValue": 40000000,
    "deadlineDays": 30,
    "priority": "urgent",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۴۹ تماس با ۲۲ تأمین‌کننده.",
    "createdAt": "2026-09-05T14:12:41.719000Z"
  },
  {
    "id": "r1009",
    "code": "BTR-1009",
    "title": "کیف و کوله",
    "cat": "print",
    "qty": "ذی‌نفع: تریبون",
    "neededValue": 41610000,
    "offeredValue": 41610000,
    "deadlineDays": 30,
    "priority": "normal",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۲۶ تماس با ۷ تأمین‌کننده.",
    "createdAt": "2026-05-24T14:52:25.603000Z"
  },
  {
    "id": "r1010",
    "code": "BTR-1010",
    "title": "شیرآلات",
    "cat": "building",
    "qty": "ذی‌نفع: سایر نیازهای ایماژ",
    "neededValue": 51612000,
    "offeredValue": 51612000,
    "deadlineDays": 30,
    "priority": "normal",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۲۳ تماس با ۸ تأمین‌کننده.",
    "createdAt": "2026-04-22T07:20:06.059000Z"
  },
  {
    "id": "r1011",
    "code": "BTR-1011",
    "title": "روغن (مایحتاج آویشه)",
    "cat": "food",
    "qty": "ذی‌نفع: آویشه",
    "neededValue": 78800000,
    "offeredValue": 78800000,
    "deadlineDays": 30,
    "priority": "urgent",
    "crmMatch": true,
    "note": "از لاگ واقعی تماس: ۸۰ تماس با ۱۹ تأمین‌کننده.",
    "createdAt": "2026-07-29T10:56:38.664000Z"
  }
];

const RAW_DEALS: RawDeal[] = [
  {
    "id": "d1",
    "companyId": "s-gostaresh-seda-com",
    "requestId": "r1001",
    "value": 33600000,
    "score": 0,
    "owner": "hadi",
    "callCount": 15,
    "createdAt": "2026-07-01T10:14:05.913000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 33600000,
      "commissionPct": 0.0,
      "note": "دو تا میکروفون Lark M2 Combo — از لیست"
    },
    "activities": [
      {
        "id": "a0-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-22T08:30:00Z",
        "text": "توافق ثبت شد — ۳۳,۶۰۰,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a0-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-16T13:48:23.522000Z",
        "text": "تماس با سرداری — قرار شد بهش نامه بدم."
      },
      {
        "id": "a0-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T08:41:53.237000Z",
        "text": "تماس با فراتک (شجاعیان) — پاسخگو نبودند."
      },
      {
        "id": "a0-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-08T12:43:34.254000Z",
        "text": "تماس با فراتک (شجاعیان) — خانم شجاعیان این هفته نیست."
      },
      {
        "id": "a0-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T08:45:30.751000Z",
        "text": "تماس با فراتک (شجاعیان) — تمدید میخواست منم گفتم نمیتونم تمدید بدم. قرار شد کمپین رو چک کنه اگه خواست کاهش یا افزایشش بدیم"
      },
      {
        "id": "a0-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-02T08:55:28.598000Z",
        "text": "تماس با فراتک (شجاعیان) — بازم داشت تلفن صحبت میکرد همکارش شماره گرفت بده که زنگ بزنه بهم"
      },
      {
        "id": "a0-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-02T06:56:45.898000Z",
        "text": "تماس با فراتک (شجاعیان) — خانم شجاعیان در حال مکالمه بود قرار شد نیم ساعت دیگه تماس بگیریم داخلی 102"
      }
    ]
  },
  {
    "id": "d2",
    "companyId": "s-sedastore-com",
    "requestId": "r1001",
    "value": 68950000,
    "score": 0,
    "owner": "hadi",
    "callCount": 14,
    "createdAt": "2026-05-26T11:04:05.398000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 68950000,
      "commissionPct": 3.5,
      "note": "5 عدد میکروفون و یک پایه میکروفون — از لیست (استفاده نشده.)"
    },
    "activities": [
      {
        "id": "a1-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-25T09:03:44.323000Z",
        "text": "تماس با جبارزاده — پاسخگو نبودند."
      },
      {
        "id": "a1-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-19T06:41:40.395000Z",
        "text": "تماس با جبارزاده — گفت وسط جلسه ام تکست بده. گفتم باهام بعدا تماس بگیر."
      },
      {
        "id": "a1-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T10:05:28.931000Z",
        "text": "تماس با جبارزاده — گفت با محدودیت های لیست یه کم اذیته / گفت من هم محصولات محدود بهت بگم؟ گفتم شرایطت رو بیار سرش بشینیم صحبت کنیم."
      },
      {
        "id": "a1-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T10:43:55.919000Z",
        "text": "تماس با جبارزاده — پاسخگو نبودند."
      },
      {
        "id": "a1-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-08T10:01:37.053000Z",
        "text": "تماس با جبارزاده — گفت مجموعه تعطیل بوده هفته بعد خبر میده"
      },
      {
        "id": "a1-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-01T08:21:47.758000Z",
        "text": "تماس با جبارزاده — گفت بفرستم یه چک بکنه ببینه میتونه بده (آفر 40 درصد نقد دارم بهش میدم)"
      },
      {
        "id": "a1-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-06-03T08:30:00Z",
        "text": "توافق ثبت شد — ۶۸,۹۵۰,۰۰۰ تومان، کمیسیون ۳.۵٪"
      }
    ]
  },
  {
    "id": "d3",
    "companyId": "s-avazac-com",
    "requestId": "r1001",
    "value": 51275000,
    "score": 0,
    "owner": "hadi",
    "callCount": 33,
    "createdAt": "2026-06-22T14:51:11.906000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-18T11:58:33.964000Z",
    "activities": [
      {
        "id": "a2-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-16T11:58:33.964000Z",
        "text": "تماس با زیارتی — یه خانمی برداشت گفت جلسه س تماس میگیره"
      },
      {
        "id": "a2-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-16T09:43:36.884000Z",
        "text": "تماس با زیارتی — گفت بذار ساعت 15 یه چک میکنم با بازرگانی ببینم چی کار میتونن انجام بدن"
      },
      {
        "id": "a2-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T10:07:30.039000Z",
        "text": "تماس با زیارتی — پشت موتور بود قرار شد ساعت 4 باهاش تماس بگیرم"
      },
      {
        "id": "a2-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-28T09:05:49.057000Z",
        "text": "تماس با زیارتی — پاسخگو نبودند."
      },
      {
        "id": "a2-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-28T07:38:21.386000Z",
        "text": "تماس با زیارتی — پاسخگو نبودند."
      },
      {
        "id": "a2-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-25T13:45:11.200000Z",
        "text": "تماس با زیارتی — گفتم بیا یه جنس دیگه کار کنیم گفت بذار این هفته ببینیم چه اتفاقی میفته."
      }
    ]
  },
  {
    "id": "d4",
    "companyId": "s-tehranmelody-com",
    "requestId": "r1001",
    "value": 51275000,
    "score": 0,
    "owner": "hadi",
    "callCount": 11,
    "createdAt": "2026-06-13T10:31:15.407000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-17T10:10:31.565000Z",
    "activities": [
      {
        "id": "a3-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T10:10:31.565000Z",
        "text": "تماس با بیگی — پاسخگو نبودند."
      },
      {
        "id": "a3-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-13T09:55:51.440000Z",
        "text": "تماس با بیگی — گفت امروز مجدد"
      },
      {
        "id": "a3-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-23T09:00:20.993000Z",
        "text": "تماس با بیگی — پیگیری کردم لینک و انکرش رو قرار بده."
      },
      {
        "id": "a3-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-22T12:58:54.186000Z",
        "text": "تماس با بیگی — سوال داشت که چرا نمیتونه پرداخت انجام بده."
      },
      {
        "id": "a3-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-22T12:07:08.148000Z",
        "text": "تماس با بیگی — گفت کمترش کن بیاد زیر 10 تومن"
      },
      {
        "id": "a3-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-22T08:53:40.174000Z",
        "text": "تماس با بیگی — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d5",
    "companyId": "s-maclink-ir",
    "requestId": "r1001",
    "value": 51275000,
    "score": 0,
    "owner": "hadi",
    "callCount": 6,
    "createdAt": "2026-06-30T09:27:32.057000Z",
    "stage": "contacted",
    "nextFollowUp": "2026-07-02T11:34:34.205000Z",
    "activities": [
      {
        "id": "a4-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T11:34:34.205000Z",
        "text": "تماس با شیرانی — پاسخگو نبودند."
      },
      {
        "id": "a4-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T11:04:45.926000Z",
        "text": "تماس با شیرانی — پاسخگو نبودند."
      },
      {
        "id": "a4-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T10:14:35.618000Z",
        "text": "تماس با شیرانی — پاسخگو نبودند."
      },
      {
        "id": "a4-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T09:42:52.200000Z",
        "text": "تماس با شیرانی — پاسخگو نبودند."
      },
      {
        "id": "a4-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T09:42:51.071000Z",
        "text": "تماس با شیرانی — پاسخگو نبودند."
      },
      {
        "id": "a4-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T09:27:32.057000Z",
        "text": "تماس با مسئول — شماره آقای شیرانی رو گرفتم تیم فنی مجموعه شون"
      }
    ]
  },
  {
    "id": "d6",
    "companyId": "s-kharidche-com",
    "requestId": "r1001",
    "value": 51275000,
    "score": 0,
    "owner": "hadi",
    "callCount": 1,
    "createdAt": "2026-05-25T12:57:53.692000Z",
    "stage": "lost",
    "nextFollowUp": null,
    "loseInfo": {
      "reason": "عدم تمایل به تهاتر",
      "note": "گفت خودش تامین کننده داره و نمیتونه تهاتر انجام بده روی کالاهایی که ارائه میده. صدا استور رو معرفی کرد بهم"
    },
    "activities": [
      {
        "id": "a5-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-25T12:57:53.692000Z",
        "text": "تماس با مسئول — گفت خودش تامین کننده داره و نمیتونه تهاتر انجام بده روی کالاهایی که ارائه میده. صدا استور رو معرفی کرد بهم"
      },
      {
        "id": "a5-l",
        "type": "lose",
        "by": "hadi",
        "date": "2026-05-25T12:57:53.692000Z",
        "text": "شکست — دلیل: عدم تمایل به تهاتر"
      }
    ]
  },
  {
    "id": "d7",
    "companyId": "s-kharidaccount-ir",
    "requestId": "r1002",
    "value": 5150000,
    "score": 0,
    "owner": "hadi",
    "callCount": 14,
    "createdAt": "2026-05-25T12:01:44.437000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 5150000,
      "commissionPct": 0.0,
      "note": "20 دلار API برای نمناک — از لیست"
    },
    "activities": [
      {
        "id": "a6-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-15T08:30:00Z",
        "text": "توافق ثبت شد — ۵,۱۵۰,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a6-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-25T12:26:52.318000Z",
        "text": "تماس با روح الله نژاد — پاسخگو نبودند."
      },
      {
        "id": "a6-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T11:04:44.098000Z",
        "text": "تماس با روح الله نژاد — پاسخگو نبودند."
      },
      {
        "id": "a6-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-30T09:27:27.254000Z",
        "text": "تماس با روح الله نژاد — پاسخگو نبودند."
      },
      {
        "id": "a6-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-23T12:38:59.734000Z",
        "text": "تماس با روح الله نژاد — پاسخگو نبودند."
      },
      {
        "id": "a6-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-14T14:19:12.980000Z",
        "text": "تماس با روح الله نژاد — پاسخگو نبودند."
      },
      {
        "id": "a6-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T07:19:50.471000Z",
        "text": "تماس با روح الله نژاد — ازش پرسیدم که مشکل در مورد اکانت چی بوده. گویا مشکل پرداخت داره و نمیتونه اکانت رو بگیره."
      }
    ]
  },
  {
    "id": "d8",
    "companyId": "s-cafearz-com",
    "requestId": "r1002",
    "value": 19597500,
    "score": 0,
    "owner": "hadi",
    "callCount": 12,
    "createdAt": "2026-08-01T08:10:23.758000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 19597500,
      "commissionPct": 0.0,
      "note": "اکانت ChatGPT متینه — از لیست"
    },
    "activities": [
      {
        "id": "a7-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-15T11:05:32.354000Z",
        "text": "تماس با پولادیان — اوکی نبود با تهاتر ChatGPT بیزنس"
      },
      {
        "id": "a7-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-19T08:30:00Z",
        "text": "توافق ثبت شد — ۱۹,۵۹۷,۵۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a7-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-18T11:59:57.398000Z",
        "text": "تماس با پولادیان — در مورد عدم استفاده از پنل قرار شد با مدیرعامل صحبت کنه و بهم خبر بده. در مورد کمپین هم گفت احتمالا فردا پس فردا در میاد"
      },
      {
        "id": "a7-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-10T12:09:46.842000Z",
        "text": "تماس با پولادیان — گفت اسپاتیفای و اپل موزیک هم میشه گرفت ولی پروسه داره. قرار شد نامه رو براش بفرستم بره چک کنه و خبر بده."
      },
      {
        "id": "a7-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-10T12:09:44.598000Z",
        "text": "تماس با چشمه نور — پاسخگو نبودند."
      },
      {
        "id": "a7-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-10T08:51:33.216000Z",
        "text": "تماس با چشمه نور — پاسخگو نبودند."
      },
      {
        "id": "a7-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-10T08:03:28.031000Z",
        "text": "تماس با چشمه نور — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d9",
    "companyId": "s-digitalro-ir",
    "requestId": "r1002",
    "value": 12798000,
    "score": 0,
    "owner": "hadi",
    "callCount": 4,
    "createdAt": "2026-05-25T12:01:46.498000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 12798000,
      "commissionPct": 0.0,
      "note": "دو اکانت کرسر طلاجات و فنی — از لیست"
    },
    "activities": [
      {
        "id": "a8-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-20T08:30:00Z",
        "text": "توافق ثبت شد — ۱۲,۷۹۸,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a8-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-08T09:13:02.775000Z",
        "text": "تماس با غلاملو — قرار شد براش بفرستم که وایرال مارکت رو ببینه"
      },
      {
        "id": "a8-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T07:38:53.092000Z",
        "text": "تماس با غلاملو — پاسخگو نبودند."
      },
      {
        "id": "a8-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-01T11:35:09.967000Z",
        "text": "تماس با غلاملو — بهش پیشنهاد بک لینک و لینک پرومکس رو دادم."
      },
      {
        "id": "a8-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-25T12:01:46.498000Z",
        "text": "تماس با غلاملو — بهش گفتم لیستمون مجدد تکمیل شده و میتونن بیان استفاده کنن. ازم خواست توی تلگرام براش بفرستم و فرستادم"
      }
    ]
  },
  {
    "id": "d10",
    "companyId": "s-hooshbaz-com",
    "requestId": "r1002",
    "value": 4789500,
    "score": 0,
    "owner": "hadi",
    "callCount": 9,
    "createdAt": "2026-09-19T09:55:46.996000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-10-05T08:49:17.995000Z",
    "activities": [
      {
        "id": "a9-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-10-03T08:49:17.995000Z",
        "text": "تماس با میرزایی — پاسخگو نبودند."
      },
      {
        "id": "a9-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-30T08:13:58.510000Z",
        "text": "تماس با میرزایی — بدون یادداشت"
      },
      {
        "id": "a9-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-28T09:43:32.677000Z",
        "text": "تماس با میرزایی — پاسخگو نبودند."
      },
      {
        "id": "a9-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-26T11:33:22.576000Z",
        "text": "تماس با میرزایی — پاسخگو نبودند."
      },
      {
        "id": "a9-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-26T10:04:05.382000Z",
        "text": "تماس با میرزایی — پاسخگو نبودند."
      },
      {
        "id": "a9-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-22T08:18:33.483000Z",
        "text": "تماس با میرزایی — گفت کمپینش امروز احتمالا نهایی میشه."
      }
    ]
  },
  {
    "id": "d11",
    "companyId": "s-trapay-net",
    "requestId": "r1002",
    "value": 4789500,
    "score": 0,
    "owner": "hadi",
    "callCount": 8,
    "createdAt": "2026-09-13T14:29:17.946000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-30T13:26:47.645000Z",
    "activities": [
      {
        "id": "a10-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-28T13:26:47.645000Z",
        "text": "تماس با پاکدامن — خیلی راجع به لیست و این که نمیخواد زودتر اعتبار بده دغدغه داشت. قرار شد اول اون کمپین ببنده بعد ما اکانت بگیریم ازش. راجع به سوشال و تیم اجراییش هم ازم پرسید. گفتم سوشال یه سری رسانه ها رو میتونم بهش بدم ولی"
      },
      {
        "id": "a10-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-26T10:04:05.382000Z",
        "text": "تماس با پاکدامن — پاسخگو نبودند."
      },
      {
        "id": "a10-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-23T07:51:06.718000Z",
        "text": "تماس با پاکدامن — پاسخگو نبودند."
      },
      {
        "id": "a10-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-20T10:17:37.161000Z",
        "text": "تماس با پاکدامن — بهش پیشنهاد این رو دادم که ماهانه باهات حساب میکنم تو بیا یکساله بده هر ماه کمپینت رو ببند"
      },
      {
        "id": "a10-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-20T09:08:03.099000Z",
        "text": "تماس با پاکدامن — گفت بذار عددش رو در بیارم بهت خبر میدم."
      },
      {
        "id": "a10-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-19T10:12:09.618000Z",
        "text": "تماس با پاکدامن — قرار شد براش چیزی که نیاز دارم رو بفرستم که فکر کنه خبر بده بهمون"
      }
    ]
  },
  {
    "id": "d12",
    "companyId": "s-safirpayment-com",
    "requestId": "r1002",
    "value": 4789500,
    "score": 0,
    "owner": "hadi",
    "callCount": 1,
    "createdAt": "2026-09-14T09:20:32.360000Z",
    "stage": "lost",
    "nextFollowUp": null,
    "loseInfo": {
      "reason": "پروژهٔ طرف مقابل لغو شد",
      "note": "پروژه شون کلا کنسل شده."
    },
    "activities": [
      {
        "id": "a11-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-14T09:20:32.360000Z",
        "text": "تماس با مسئول — پروژه شون کلا کنسل شده."
      },
      {
        "id": "a11-l",
        "type": "lose",
        "by": "hadi",
        "date": "2026-09-14T09:20:32.360000Z",
        "text": "شکست — دلیل: پروژهٔ طرف مقابل لغو شد"
      }
    ]
  },
  {
    "id": "d13",
    "companyId": "s-rio-coffee",
    "requestId": "r1003",
    "value": 61000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 27,
    "createdAt": "2026-05-24T07:54:06.805000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 61000000,
      "commissionPct": 0.0,
      "note": "دو تا دستگاه قهوه ساز — از لیست"
    },
    "activities": [
      {
        "id": "a12-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-01T08:30:00Z",
        "text": "توافق ثبت شد — ۶۱,۰۰۰,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a12-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-01T08:05:29.046000Z",
        "text": "تماس با خانم مرادی — بدون یادداشت"
      },
      {
        "id": "a12-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-20T11:14:01.901000Z",
        "text": "تماس با خانم صدقی — گفت از مرداد تازه میخوان شروع کنن."
      },
      {
        "id": "a12-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-20T11:13:14.510000Z",
        "text": "تماس با خانم مرادی — گفت دوتا رنگ داره کدوم رو میخواد"
      },
      {
        "id": "a12-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T09:45:14.682000Z",
        "text": "تماس با خانم مرادی — گفت سفارشتون امروز ارسال میشه"
      },
      {
        "id": "a12-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-08T10:01:41.034000Z",
        "text": "تماس با خانم مرادی — جزئیات سفارشمون رو بهشون دادم دستگاه ها رو هم قرار شد بهم خبر بده"
      },
      {
        "id": "a12-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-01T12:23:39.279000Z",
        "text": "تماس با خانم مرادی — با تهاتر قهوه در سفارش جدید اوکی بود بحث اسپرسو ساز رو هم گفت هفته دیگه خبر میده"
      }
    ]
  },
  {
    "id": "d14",
    "companyId": "s-irancoffe-com",
    "requestId": "r1003",
    "value": 88000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 4,
    "createdAt": "2026-05-31T11:44:12.525000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 88000000,
      "commissionPct": 0.0,
      "note": "قهوه ساز آرزو — از لیست"
    },
    "activities": [
      {
        "id": "a13-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-02T08:30:00Z",
        "text": "توافق ثبت شد — ۸۸,۰۰۰,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a13-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T11:16:06.322000Z",
        "text": "تماس با بخشنده — پاسخگو نبودند."
      },
      {
        "id": "a13-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T10:45:38.702000Z",
        "text": "تماس با بخشنده — راهنماییم کرد که چیا دارن و چیا ندارن"
      },
      {
        "id": "a13-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T09:45:30.360000Z",
        "text": "تماس با بخشنده — بدون یادداشت"
      },
      {
        "id": "a13-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T11:44:12.525000Z",
        "text": "تماس با سور — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d15",
    "companyId": "s-elikala-com",
    "requestId": "r1003",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 6,
    "createdAt": "2026-06-01T12:56:56.493000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-05T09:10:43.538000Z",
    "activities": [
      {
        "id": "a14-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T09:10:43.538000Z",
        "text": "تماس با مظلومی — پاسخگو نبودند."
      },
      {
        "id": "a14-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-25T08:24:06.177000Z",
        "text": "تماس با مظلومی — هنوز کاراشون رو سئوکار داره پیش میبره."
      },
      {
        "id": "a14-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-03T11:34:03.559000Z",
        "text": "تماس با مظلومی — یکی دو ماه دیگه باید رپورتاژامونو شروع کنیم"
      },
      {
        "id": "a14-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-02T10:09:41.551000Z",
        "text": "تماس با مظلومی — پاسخگو نبودند."
      },
      {
        "id": "a14-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-01T12:56:56.704000Z",
        "text": "تماس با مظلومی — گفت برام آدرس سایت رو بفرست برم قیمت ها رو ببینم"
      },
      {
        "id": "a14-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-01T12:56:56.493000Z",
        "text": "تماس با مظلومی — کاملا راهنماییش کردم که چطور میتونه وارد پنل بشه و من روی کدوم رسانه ها میتونم باهاش تهاتر انجام بدم."
      }
    ]
  },
  {
    "id": "d16",
    "companyId": "s-takkalaban-com",
    "requestId": "r1003",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 4,
    "createdAt": "2026-05-31T13:43:17.861000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-06-03T13:15:21.651000Z",
    "activities": [
      {
        "id": "a15-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-01T13:15:21.651000Z",
        "text": "تماس با مستانی — پاسخگو نبودند."
      },
      {
        "id": "a15-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-01T12:59:30.920000Z",
        "text": "تماس با مستانی — پاسخگو نبودند."
      },
      {
        "id": "a15-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T13:43:20.917000Z",
        "text": "تماس با مستانی — گفت اوکی هست با تهاتر فقط باید تیم سئوش برنامه آف پیج رو بفرسته که بررسی کنه."
      },
      {
        "id": "a15-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T13:43:17.861000Z",
        "text": "تماس با مستانی — براش لیست رو فرستادم و راهنماییش کردم که جزئیات رپورتاژها رو ببینه"
      }
    ]
  },
  {
    "id": "d17",
    "companyId": "s-delonghi-ir-com",
    "requestId": "r1003",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 2,
    "createdAt": "2026-05-31T11:43:14.525000Z",
    "stage": "contacted",
    "nextFollowUp": "2026-06-02T11:43:15.988000Z",
    "activities": [
      {
        "id": "a16-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T11:43:15.988000Z",
        "text": "تماس با رشیدیان — پاسخگو نبودند."
      },
      {
        "id": "a16-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T11:43:14.525000Z",
        "text": "تماس با مسئول — گفت تهاتر ندارن شماره مدیر فروششون رو گرفتم."
      }
    ]
  },
  {
    "id": "d18",
    "companyId": "s-kalakadehhendijan-com",
    "requestId": "r1003",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 2,
    "createdAt": "2026-05-31T13:43:03.058000Z",
    "stage": "lost",
    "nextFollowUp": null,
    "loseInfo": {
      "reason": "نیازی به تبلیغات ندارند",
      "note": "گفت الان چون رپورتاژهاش رو گرفته نیازی نداره گفتم بعدا هم میتونم باهاش تهاتر انجام بدم و میتونه باهام تماس بگیره"
    },
    "activities": [
      {
        "id": "a17-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-01T13:01:40.079000Z",
        "text": "تماس با گشتیل — گفت الان چون رپورتاژهاش رو گرفته نیازی نداره گفتم بعدا هم میتونم باهاش تهاتر انجام بدم و میتونه باهام تماس بگیره"
      },
      {
        "id": "a17-l",
        "type": "lose",
        "by": "hadi",
        "date": "2026-06-01T13:01:40.079000Z",
        "text": "شکست — دلیل: نیازی به تبلیغات ندارند"
      },
      {
        "id": "a17-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T13:43:03.058000Z",
        "text": "تماس با گشتیل — گفت سمت تسمینو تازه کمپین بسته ولی قرار شد خبر بده بهم."
      }
    ]
  },
  {
    "id": "d19",
    "companyId": "s-diakosoren-com",
    "requestId": "r1004",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 9,
    "createdAt": "2026-06-06T06:56:52.880000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 101454000,
      "commissionPct": 2.0,
      "note": "ظروف پلاستیکی — از لیست"
    },
    "activities": [
      {
        "id": "a18-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-22T12:21:53.106000Z",
        "text": "تماس با فرهادی — فاکتور میخواست بهش گفتم روی تهاتر غیررسمی مون فاکتور نداریم براش اکسل جزئیات فرستادم"
      },
      {
        "id": "a18-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-02T11:33:23.580000Z",
        "text": "تماس با فرهادی — گفت فعلا که آف پیج نیاز نداریم یکتانت میخواست گفتم نمیتونم بدم در مورد"
      },
      {
        "id": "a18-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T11:06:27.038000Z",
        "text": "تماس با خانم لطفی — نرسیده بود دفتر گفت برسم سفارش رو چک میکنم"
      },
      {
        "id": "a18-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T10:44:00.295000Z",
        "text": "تماس با خانم لطفی — بدون یادداشت"
      },
      {
        "id": "a18-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-20T08:57:04.120000Z",
        "text": "تماس با خانم لطفی — گفت توی بله براش بفرستم که سفارشم رو چک کنه و نهایی کنه."
      },
      {
        "id": "a18-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-16T13:03:10.768000Z",
        "text": "تماس با فرهادی — قرار شد براش بیشتر کمپین ببندم و سری بعدی بعد از نیمه تیر مجدد ازشون کالا بگیریم."
      },
      {
        "id": "a18-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-06-08T08:30:00Z",
        "text": "توافق ثبت شد — ۱۰۱,۴۵۴,۰۰۰ تومان، کمیسیون ۲٪"
      }
    ]
  },
  {
    "id": "d20",
    "companyId": "s-yekpack-ir",
    "requestId": "r1004",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 21,
    "createdAt": "2026-07-22T09:22:43.627000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-22T11:13:54.953000Z",
    "activities": [
      {
        "id": "a19-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-20T11:13:54.953000Z",
        "text": "تماس با مشعوف — پاسخگو نبودند."
      },
      {
        "id": "a19-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-31T13:53:26.308000Z",
        "text": "تماس با مشعوف — پاسخگو نبودند."
      },
      {
        "id": "a19-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T14:15:37.889000Z",
        "text": "تماس با مشعوف — در دسترس نیست!"
      },
      {
        "id": "a19-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-22T07:57:43.600000Z",
        "text": "تماس با مشعوف — پاسخگو نبودند."
      },
      {
        "id": "a19-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-19T13:09:04.377000Z",
        "text": "تماس با مشعوف — پاسخگو نبودند."
      },
      {
        "id": "a19-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-18T09:14:43.242000Z",
        "text": "تماس با مسئول — گفت دیروز نبود ولی فکر کنم امروز اومده"
      }
    ]
  },
  {
    "id": "d21",
    "companyId": "s-farzansupply-com",
    "requestId": "r1004",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 12,
    "createdAt": "2026-06-20T12:02:51.021000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-25T14:15:37.889000Z",
    "activities": [
      {
        "id": "a20-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T14:15:37.889000Z",
        "text": "تماس با شکوری — همچنان درگیر هاستشون بودن"
      },
      {
        "id": "a20-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-20T11:13:36.792000Z",
        "text": "تماس با شکوری — یادآوری کردم بیاد از جشنواره استفاده کنه"
      },
      {
        "id": "a20-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-12T11:02:26.987000Z",
        "text": "تماس با شکوری — قرار شد کمپین ببنده اعتبارشون رو بهشون بدیم"
      },
      {
        "id": "a20-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T14:19:13.520000Z",
        "text": "تماس با شکوری — بدون یادداشت"
      },
      {
        "id": "a20-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-11T14:19:12.640000Z",
        "text": "تماس با رضوی — گفت با همون شکوری ببر جلو"
      },
      {
        "id": "a20-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-21T12:25:01.723000Z",
        "text": "تماس با شکوری — یه کم غر داشت."
      }
    ]
  },
  {
    "id": "d22",
    "companyId": "s-oil20-ir",
    "requestId": "r1004",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 9,
    "createdAt": "2026-08-01T08:05:07.080000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-02T13:55:51.518000Z",
    "activities": [
      {
        "id": "a21-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-31T13:55:51.518000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a21-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-25T09:06:28.771000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a21-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T14:15:37.889000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a21-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-18T10:57:02.798000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a21-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-16T07:37:33.958000Z",
        "text": "تماس با اسلامی — قرار شد تا غروب با من تماس بگیره بهم خبرش رو بده"
      },
      {
        "id": "a21-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T08:56:25.536000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d23",
    "companyId": "s-plasta-ir",
    "requestId": "r1004",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 8,
    "createdAt": "2026-07-22T09:28:53.556000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-10-05T08:49:13.967000Z",
    "activities": [
      {
        "id": "a22-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-10-03T08:49:13.967000Z",
        "text": "تماس با آذربایجانی — پاسخگو نبودند."
      },
      {
        "id": "a22-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-19T12:16:51.627000Z",
        "text": "تماس با آذربایجانی — پاسخگو نبودند."
      },
      {
        "id": "a22-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-16T10:26:58.310000Z",
        "text": "تماس با آذربایجانی — پاسخگو نبودند."
      },
      {
        "id": "a22-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-13T11:02:33.343000Z",
        "text": "تماس با آذربایجانی — پاسخگو نبودند."
      },
      {
        "id": "a22-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-12T13:46:30.884000Z",
        "text": "تماس با آذربایجانی — پاسخگو نبودند."
      },
      {
        "id": "a22-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-01T09:16:36.756000Z",
        "text": "تماس با آذربایجانی — گفت تا آخرای شهریور درگیر تولید هستن"
      }
    ]
  },
  {
    "id": "d24",
    "companyId": "s-oldoz-homeshop-ir",
    "requestId": "r1004",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 2,
    "createdAt": "2026-04-20T12:17:04.327000Z",
    "stage": "lost",
    "nextFollowUp": null,
    "loseInfo": {
      "reason": "آمادگی مالی ندارند",
      "note": "گفت دوست دارن تبلیغات کنن ولی هم محصولاتشون در لحظه تامین نیست و هم آمادگی مالی برای همکاری رو ندارن."
    },
    "activities": [
      {
        "id": "a23-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T09:14:19.934000Z",
        "text": "تماس با خانم خیری — پاسخگو نبودند."
      },
      {
        "id": "a23-l",
        "type": "lose",
        "by": "hadi",
        "date": "2026-08-05T09:14:19.934000Z",
        "text": "شکست — دلیل: آمادگی مالی ندارند"
      },
      {
        "id": "a23-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-04-20T12:17:04.327000Z",
        "text": "تماس با خانم خیری — گفت دوست دارن تبلیغات کنن ولی هم محصولاتشون در لحظه تامین نیست و هم آمادگی مالی برای همکاری رو ندارن."
      }
    ]
  },
  {
    "id": "d25",
    "companyId": "s-tajhizfood-com",
    "requestId": "r1005",
    "value": 230000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 11,
    "createdAt": "2026-07-13T12:35:28.618000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 230000000,
      "commissionPct": 0.0,
      "note": "گرم خانه 200 نفره — از لیست"
    },
    "activities": [
      {
        "id": "a24-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-10-03T09:05:17.125000Z",
        "text": "تماس با خانم جعفرآبادی — گفت یه باگی داشتیم توی وبسایتمون من دارم اون رو حل میکنم یکی دو هفته دیگه دوباره شروع میکنیم ایشالا استفاده میکنیم"
      },
      {
        "id": "a24-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-16T07:30:57.974000Z",
        "text": "تماس با طباطبایی — در مورد نصب ازش پرسیدم قرار شد یه نفر رو اوکی کنه"
      },
      {
        "id": "a24-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-09T08:30:00Z",
        "text": "توافق ثبت شد — ۲۳۰,۰۰۰,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a24-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-09T07:55:01.812000Z",
        "text": "تماس با طباطبایی — گفت داره تحویل میده دستگاه رو"
      },
      {
        "id": "a24-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-09T07:10:56.822000Z",
        "text": "تماس با طباطبایی — پاسخگو نبودند."
      },
      {
        "id": "a24-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-08T12:43:30.104000Z",
        "text": "تماس با طباطبایی — پاسخگو نبودند."
      },
      {
        "id": "a24-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-22T09:16:59.150000Z",
        "text": "تماس با خانم جعفرآبادی — بهش تخفیف های محتوا رو ارائه دادم قرار شد بهم خبر بده که میخواد یا نه"
      }
    ]
  },
  {
    "id": "d26",
    "companyId": "s-steel-zarrin-com",
    "requestId": "r1005",
    "value": 24800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 1,
    "createdAt": "2026-08-03T09:17:41.526000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 24800000,
      "commissionPct": 0.0,
      "note": "میز کار دو طبقه — از لیست"
    },
    "activities": [
      {
        "id": "a25-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-10T08:30:00Z",
        "text": "توافق ثبت شد — ۲۴,۸۰۰,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a25-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T09:17:41.526000Z",
        "text": "تماس با پرویز — قرار شد کمپینش رو ببنده بهم خبرش رو بده."
      }
    ]
  },
  {
    "id": "d27",
    "companyId": "s-ariatajhizat-com",
    "requestId": "r1005",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 4,
    "createdAt": "2026-08-01T10:19:46.839000Z",
    "stage": "contacted",
    "nextFollowUp": "2026-08-05T08:10:04.504000Z",
    "activities": [
      {
        "id": "a26-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T08:10:04.504000Z",
        "text": "تماس با محرم زاده — پاسخگو نبودند."
      },
      {
        "id": "a26-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-02T10:42:01.084000Z",
        "text": "تماس با محرم زاده — پاسخگو نبودند."
      },
      {
        "id": "a26-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-01T12:33:38.106000Z",
        "text": "تماس با محرم زاده — پاسخگو نبودند."
      },
      {
        "id": "a26-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-01T10:19:46.839000Z",
        "text": "تماس با محرم زاده — همکاریم تموم شده. شماره میفرستم که تماس بگیرین"
      }
    ]
  },
  {
    "id": "d28",
    "companyId": "s-kalalite-com",
    "requestId": "r1005",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 2,
    "createdAt": "2026-07-13T12:35:32.565000Z",
    "stage": "contacted",
    "nextFollowUp": "2026-07-15T12:35:33.084000Z",
    "activities": [
      {
        "id": "a27-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-13T12:35:33.084000Z",
        "text": "تماس با احمدی — بدون یادداشت"
      },
      {
        "id": "a27-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-13T12:35:32.565000Z",
        "text": "تماس با کارشناس امین اچ — گفت برو با مدیر فروش خانم اسدپور حرف بزن. (بیخیال شدم چون خیلی داستان داره)"
      }
    ]
  },
  {
    "id": "d29",
    "companyId": "s-alborztajhiz-com",
    "requestId": "r1005",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 1,
    "createdAt": "2026-07-22T11:56:06.079000Z",
    "stage": "queued",
    "nextFollowUp": "2026-07-24T11:56:06.079000Z",
    "activities": [
      {
        "id": "a28-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-22T11:56:06.079000Z",
        "text": "تماس با مرادی — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d30",
    "companyId": "s-abzarborj-com",
    "requestId": "r1006",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 5,
    "createdAt": "2026-06-09T11:26:05.833000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 35800000,
      "commissionPct": 0.0,
      "note": "یک مخزن و یک پمپ  به مهدی فروخته شده — از لیست"
    },
    "activities": [
      {
        "id": "a29-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-16T10:33:01.879000Z",
        "text": "تماس با خانم نصیری — هماهنگی های تحویل و بازگشت کالا رو باهاش انجام دادم."
      },
      {
        "id": "a29-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-06-14T08:30:00Z",
        "text": "توافق ثبت شد — ۳۵,۸۰۰,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a29-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-10T07:03:22.480000Z",
        "text": "تماس با خانم نصیری — پیگیری کردم که آیا با مدیریت صحبت کرده راجع به تهاتر یا نه."
      },
      {
        "id": "a29-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T12:31:21.573000Z",
        "text": "تماس با بشیر — شماره دیجیتال مارکترش رو داد که با هم صحبت کنیم"
      },
      {
        "id": "a29-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T12:31:20.477000Z",
        "text": "تماس با خانم نصیری — قرار شد براش چیزایی که میتونم ارائه بدم رو بفرستم و اون هم تایید مدیریت رو بگیره که بتونیم با هم همکاری داشته باشیم"
      },
      {
        "id": "a29-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T11:26:05.833000Z",
        "text": "تماس با بشیر — پاسخگو نبودند. دفعه بعدی با سیم کارت زنگ بزنم"
      }
    ]
  },
  {
    "id": "d31",
    "companyId": "s-avinpump-com",
    "requestId": "r1006",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 10,
    "createdAt": "2026-06-09T11:22:42.835000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-06-19T07:00:59.863000Z",
    "activities": [
      {
        "id": "a30-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-17T07:00:59.863000Z",
        "text": "تماس با بیگوند — پاسخگو نبودند."
      },
      {
        "id": "a30-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-15T13:46:35.514000Z",
        "text": "تماس با بیگوند — همکاری نمیکنه."
      },
      {
        "id": "a30-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-15T13:06:44.264000Z",
        "text": "تماس با بیگوند — پاسخگو نبودند"
      },
      {
        "id": "a30-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-15T12:27:02.113000Z",
        "text": "تماس با بیگوند — پاسخگو نبودند"
      },
      {
        "id": "a30-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-15T09:05:01.052000Z",
        "text": "تماس با بیگوند — گفت با بچه های سایت صحبت کنه خبر میده."
      },
      {
        "id": "a30-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-15T09:03:33.237000Z",
        "text": "تماس با بیگوند — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d32",
    "companyId": "s-etesalonline-com",
    "requestId": "r1006",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 10,
    "createdAt": "2026-06-09T11:19:41.012000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-06-23T09:16:13.647000Z",
    "activities": [
      {
        "id": "a31-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-21T09:16:13.647000Z",
        "text": "تماس با نوری — پاسخگو نبودند."
      },
      {
        "id": "a31-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-20T10:32:10.555000Z",
        "text": "تماس با نوری — پاسخگو نبودند."
      },
      {
        "id": "a31-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-17T07:01:04.746000Z",
        "text": "تماس با نوری — پاسخگو نبودند."
      },
      {
        "id": "a31-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-15T08:28:37.948000Z",
        "text": "تماس با خطیبی — گفت آقای نوری تمایلی به تهاتر ندارند."
      },
      {
        "id": "a31-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-10T14:11:34.957000Z",
        "text": "تماس با نوری — پاسخگو نبودند."
      },
      {
        "id": "a31-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-10T08:22:57.373000Z",
        "text": "تماس با نوری — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d33",
    "companyId": "s-parsaradshop-com",
    "requestId": "r1006",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 8,
    "createdAt": "2026-06-06T14:13:38.003000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-06-24T13:33:48.472000Z",
    "activities": [
      {
        "id": "a32-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-22T13:33:48.472000Z",
        "text": "تماس با رضوی — صدا نمیرفت."
      },
      {
        "id": "a32-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-20T11:38:52.702000Z",
        "text": "تماس با رضوی — پاسخگو نبودند."
      },
      {
        "id": "a32-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-16T10:33:04.157000Z",
        "text": "تماس با رضوی — پاسخگو نبودند."
      },
      {
        "id": "a32-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T10:56:54.937000Z",
        "text": "تماس با رضوی — بیمارستان بود احتمالا برای بچه ش. گفت الان یه کم مشکل دارم عمل که انجام بشه بعدش صحبت میکنم"
      },
      {
        "id": "a32-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T09:57:11.403000Z",
        "text": "تماس با رضوی — بدون یادداشت"
      },
      {
        "id": "a32-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-08T10:09:57.738000Z",
        "text": "تماس با رضوی — از تسمینو داره خرید میکنه گفت با کارفرما صحبت کنه خبرش رو بهم میده."
      }
    ]
  },
  {
    "id": "d34",
    "companyId": "s-sayalmarket-com",
    "requestId": "r1006",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 5,
    "createdAt": "2026-06-09T11:36:30.392000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-06-12T07:03:25.262000Z",
    "activities": [
      {
        "id": "a33-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-10T07:03:25.262000Z",
        "text": "تماس با بشارتی — پیگیری کردم که آیا تونسته کمپین ببنده"
      },
      {
        "id": "a33-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T12:01:21.199000Z",
        "text": "تماس با بشارتی — قرار شد مینیمم در حدی که ما یه محصول بتونیم ازش برداریم کمپین ببنده. تلگرام هم براش لیست رو ارسال کردم."
      },
      {
        "id": "a33-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T11:36:36.379000Z",
        "text": "تماس با بشارتی — ایشون سئوکار بود و خیلی هم اوکی بود با تهاتر. گفت باید با کارفرما هم صحبت کنم."
      },
      {
        "id": "a33-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T11:36:33.083000Z",
        "text": "تماس با عظیمی نیا — گفت بذار من با آقای بشارتی یه صحبتی بکنم که ببینم نیاز دارن یا نه اگه ایشون اوکی باشه من کالا هم بهتون میدم"
      },
      {
        "id": "a33-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T11:36:30.392000Z",
        "text": "تماس با بشارتی — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d35",
    "companyId": "s-pumpkar-co",
    "requestId": "r1006",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 2,
    "createdAt": "2026-06-09T12:10:03.198000Z",
    "stage": "lost",
    "nextFollowUp": null,
    "loseInfo": {
      "reason": "نیازی به تبلیغات ندارند",
      "note": "آدم منعطفی بود ولی مجموعه شون به فنا رفته بود و نیروهاشون رو تعدیل کرده بودن و در حال حاضر هم روی سایتشون کار نمیکردن"
    },
    "activities": [
      {
        "id": "a34-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T12:10:20.899000Z",
        "text": "تماس با مدرسی — آدم منعطفی بود ولی مجموعه شون به فنا رفته بود و نیروهاشون رو تعدیل کرده بودن و در حال حاضر هم روی سایتشون کار نمیکردن"
      },
      {
        "id": "a34-l",
        "type": "lose",
        "by": "hadi",
        "date": "2026-06-09T12:10:20.899000Z",
        "text": "شکست — دلیل: نیازی به تبلیغات ندارند"
      },
      {
        "id": "a34-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-09T12:10:03.198000Z",
        "text": "تماس با مدرسی — زنگ زدم گفتم یه پیام بهم بده که من برات معرفی مجموعه رو ارسال کنم."
      }
    ]
  },
  {
    "id": "d36",
    "companyId": "s-alefbatour-com",
    "requestId": "r1007",
    "value": 350738000,
    "score": 0,
    "owner": "hadi",
    "callCount": 10,
    "createdAt": "2026-07-13T11:26:42.112000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 350738000,
      "commissionPct": 0.0,
      "note": "تور خارجی امیررضا — از لیست"
    },
    "activities": [
      {
        "id": "a35-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T11:09:27.115000Z",
        "text": "تماس با اسماعیلی — گفت کمپینی که بستیم رو فعال کنین منم رفتم براش چک کردم توی واتس آپ فرستادم که اگه تایید بود بریم برای فعال سازی"
      },
      {
        "id": "a35-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-09T12:33:48.584000Z",
        "text": "تماس با موئذی — پیگیری انجام دادم که چطوری ارتباط برقرار کرده با مشتری"
      },
      {
        "id": "a35-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-08-09T08:30:00Z",
        "text": "توافق ثبت شد — ۳۵۰,۷۳۸,۰۰۰ تومان، کمیسیون ۰٪"
      },
      {
        "id": "a35-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-08T12:22:59.305000Z",
        "text": "تماس با پوربصیر — پاسخگو نبودند."
      },
      {
        "id": "a35-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-08T11:41:15.023000Z",
        "text": "تماس با پوربصیر — گفت چهل دقیقه دیگه تماس میگیره"
      },
      {
        "id": "a35-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T09:54:43.295000Z",
        "text": "تماس با پوربصیر — خودش چک کرده برای تیم سایتش فرستاده گفت چک میکنم و خبر میدم"
      },
      {
        "id": "a35-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T08:20:00.744000Z",
        "text": "تماس با پوربصیر — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d37",
    "companyId": "s-haftvadi-net",
    "requestId": "r1007",
    "value": 350738000,
    "score": 0,
    "owner": "hadi",
    "callCount": 14,
    "createdAt": "2026-08-05T07:24:27.522000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-19T12:01:31.765000Z",
    "activities": [
      {
        "id": "a36-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-17T12:01:31.765000Z",
        "text": "تماس با صمدی — پاسخگو نبودند."
      },
      {
        "id": "a36-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-17T10:06:04.887000Z",
        "text": "تماس با صمدی — گفت یه ساعت دیگه تماس بگیرم"
      },
      {
        "id": "a36-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-17T06:53:46.791000Z",
        "text": "تماس با صمدی — پاسخگو نبودند. (رد تماس)"
      },
      {
        "id": "a36-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T13:25:14.946000Z",
        "text": "تماس با صمدی — رپورتاژ و بک لینک و تبلیغات محیطی براش جذاب تر بود"
      },
      {
        "id": "a36-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T11:16:22.922000Z",
        "text": "تماس با خادم — گفت بهش 0937 پیام واتس آپ بدم."
      },
      {
        "id": "a36-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T11:16:20.717000Z",
        "text": "تماس با صمدی — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d38",
    "companyId": "s-rgairan-com",
    "requestId": "r1007",
    "value": 350738000,
    "score": 0,
    "owner": "hadi",
    "callCount": 11,
    "createdAt": "2026-08-03T12:18:09.441000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-21T12:16:49.904000Z",
    "activities": [
      {
        "id": "a37-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-19T12:16:49.904000Z",
        "text": "تماس با کربلایی — گفت فعلا نمیخوان هیچ بودجه ای روی تبلیغاتشون بذارن."
      },
      {
        "id": "a37-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-16T08:45:34.912000Z",
        "text": "تماس با کربلایی — گفت نیم ساعت تماس بگیر با آرش بتونی صحبت کنی"
      },
      {
        "id": "a37-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T13:19:22.090000Z",
        "text": "تماس با کربلایی — گفت با آقای شیرازی هنوز نتونستن جلسه برگزار کنن گفت هر زمان جلسه گذاشتیم خودم بهت زنگ میزنم"
      },
      {
        "id": "a37-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T13:02:45.753000Z",
        "text": "تماس با کربلایی — گفت یه پنج دیقه دیگه زنگ بزن"
      },
      {
        "id": "a37-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T10:21:49.451000Z",
        "text": "تماس با کربلایی — آرش کربلایی دفتر نبود. قرار شد فردا تماس بگیرم"
      },
      {
        "id": "a37-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-16T09:51:19.251000Z",
        "text": "تماس با کربلایی — گفت با مسئول سایتش آقای شیرازی میخواد صحبت کنه که اون بنده خدا هم سفره. قرار شد هفته بعد با هم در این مورد صحبت کنیم و احتمالا هم من لینک بشم به آقای شیرازی ببینم چی میخواد"
      }
    ]
  },
  {
    "id": "d39",
    "companyId": "s-3click-com",
    "requestId": "r1007",
    "value": 350738000,
    "score": 0,
    "owner": "hadi",
    "callCount": 7,
    "createdAt": "2026-08-03T12:22:43.569000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-07T07:19:26.207000Z",
    "activities": [
      {
        "id": "a38-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T07:19:26.207000Z",
        "text": "تماس با خانم طبقیان — بحث تبلیغاتش رو بسته. گفت خیلی دوست داریم که بتونیم باهاتون تهاتر داشته باشیم ولی"
      },
      {
        "id": "a38-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T07:19:23.973000Z",
        "text": "تماس با مسئول — پاسخگو نبودند."
      },
      {
        "id": "a38-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T06:58:53.327000Z",
        "text": "تماس با برهانی — پاسخگو نبودند."
      },
      {
        "id": "a38-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T06:58:53.238000Z",
        "text": "تماس با حسینی — پاسخگو نبودند."
      },
      {
        "id": "a38-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T12:22:47.466000Z",
        "text": "تماس با مسئول — قرار شد بعدا بهش زنگ بزنم"
      },
      {
        "id": "a38-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-03T12:22:45.316000Z",
        "text": "تماس با مسئول — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d40",
    "companyId": "s-asemanhaftom-ir",
    "requestId": "r1007",
    "value": 350738000,
    "score": 0,
    "owner": "hadi",
    "callCount": 5,
    "createdAt": "2026-06-29T10:03:46.519000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-26T13:30:30.561000Z",
    "activities": [
      {
        "id": "a39-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T13:30:30.561000Z",
        "text": "تماس با خانم سعیدی — گفت سعی میکنه در مورد اون اعتبار بهم تا شب خبر بده"
      },
      {
        "id": "a39-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-17T08:14:18.060000Z",
        "text": "تماس با خانم سعیدی — پاسخگو نبودند."
      },
      {
        "id": "a39-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T13:25:16.301000Z",
        "text": "تماس با خانم سعیدی — قرار شد فردا بهم خبر بده."
      },
      {
        "id": "a39-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-29T10:04:34.391000Z",
        "text": "تماس با خانم سعیدی — پاسخگو نبودند."
      },
      {
        "id": "a39-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-29T10:03:46.519000Z",
        "text": "تماس با خانم عرفانی — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d41",
    "companyId": "s-winbest-ir",
    "requestId": "r1008",
    "value": 40000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 10,
    "createdAt": "2026-09-13T07:51:27.588000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-28T10:34:33.792000Z",
    "activities": [
      {
        "id": "a40-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-26T10:34:33.792000Z",
        "text": "تماس با مرادی — پاسخگو نبودند."
      },
      {
        "id": "a40-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-22T08:18:37.137000Z",
        "text": "تماس با زارعی — پاسخگو نبودند."
      },
      {
        "id": "a40-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-22T08:18:35.459000Z",
        "text": "تماس با مرادی — پاسخگو نبودند."
      },
      {
        "id": "a40-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-21T10:29:06.358000Z",
        "text": "تماس با مرادی — گفت زارعی پِند من هست من بهش میگم بیاد ببینه."
      },
      {
        "id": "a40-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-21T10:28:38.168000Z",
        "text": "تماس با زارعی — پاسخگو نبودند."
      },
      {
        "id": "a40-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-19T12:25:09.583000Z",
        "text": "تماس با زارعی — گفت 50 درصد نقد میخواد گفتم بودجه نقد ندارم سمت خودم. گفت 5:30، 6:00 میان."
      }
    ]
  },
  {
    "id": "d42",
    "companyId": "s-nama-design",
    "requestId": "r1008",
    "value": 40000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 9,
    "createdAt": "2026-09-06T10:48:25.472000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-16T13:55:28.160000Z",
    "activities": [
      {
        "id": "a41-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-14T13:55:28.160000Z",
        "text": "تماس با عزیزنژاد — پاسخگو نبودند."
      },
      {
        "id": "a41-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-08T14:23:24.021000Z",
        "text": "تماس با عزیزنژاد — پاسخگو نبودند."
      },
      {
        "id": "a41-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-08T08:47:09.364000Z",
        "text": "تماس با عزیزنژاد — پاسخگو نبودند."
      },
      {
        "id": "a41-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-07T13:30:54.512000Z",
        "text": "تماس با عزیزنژاد — گفت شماره ت رو میدم به خانم محمدی"
      },
      {
        "id": "a41-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-07T13:30:53.172000Z",
        "text": "تماس با عزیزنژاد — پاسخگو نبودند."
      },
      {
        "id": "a41-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-07T09:07:07.684000Z",
        "text": "تماس با عزیزنژاد — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d43",
    "companyId": "s-anilchoob-com",
    "requestId": "r1008",
    "value": 40000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 3,
    "createdAt": "2026-09-06T12:26:54.022000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-16T13:55:58.985000Z",
    "activities": [
      {
        "id": "a42-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-14T13:55:58.985000Z",
        "text": "تماس با موسوی — پاسخگو نبودند."
      },
      {
        "id": "a42-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-08T08:50:14.923000Z",
        "text": "تماس با موسوی — گفت فردا برای بازدید حضوری میاد. قبل از دوازده."
      },
      {
        "id": "a42-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-06T12:26:54.022000Z",
        "text": "تماس با موسوی — قرار شد براش واتس آپ بفرستم بررسی کنه بهم خبر بده."
      }
    ]
  },
  {
    "id": "d44",
    "companyId": "s-dorsanco-com",
    "requestId": "r1008",
    "value": 40000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 3,
    "createdAt": "2026-09-12T13:26:52.488000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-18T08:35:57.792000Z",
    "activities": [
      {
        "id": "a43-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-16T08:35:57.792000Z",
        "text": "تماس با مفید — گفت سر جلسه س و باهام تماس میگیره."
      },
      {
        "id": "a43-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-12T13:26:54.025000Z",
        "text": "تماس با مفید — پاسخگو نبودند."
      },
      {
        "id": "a43-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-12T13:26:52.488000Z",
        "text": "تماس با خانم پیوندی — گفت در مورد تهاتر باید با خود مفید صحبت کنیم."
      }
    ]
  },
  {
    "id": "d45",
    "companyId": "s-taradis-net",
    "requestId": "r1008",
    "value": 40000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 3,
    "createdAt": "2026-09-20T09:08:04.987000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-25T07:10:56.047000Z",
    "activities": [
      {
        "id": "a44-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-23T07:10:56.047000Z",
        "text": "تماس با متولیان — کانکس هم کار نمیکنه."
      },
      {
        "id": "a44-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-21T10:22:47.975000Z",
        "text": "تماس با متولیان — گفت هنوز قیمت در نیومده. ازش پرسیدم امروز در میاد گفت ایشالا امروز در میاد."
      },
      {
        "id": "a44-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-20T09:08:04.987000Z",
        "text": "تماس با متولیان — بهش شرایط رو گفتم قرار شد بهم خبر بده"
      }
    ]
  },
  {
    "id": "d46",
    "companyId": "s-tetraglass-net",
    "requestId": "r1008",
    "value": 40000000,
    "score": 0,
    "owner": "hadi",
    "callCount": 2,
    "createdAt": "2026-09-07T07:33:56.495000Z",
    "stage": "lost",
    "nextFollowUp": null,
    "loseInfo": {
      "reason": "عدم تمایل به تهاتر",
      "note": "اوکی نبود با تهاتر. گفتم سرش صحبت کنیم گفت الان بالا سر پروژه ام نیم ساعت یه ساعت دیگه صحبت کنیم"
    },
    "activities": [
      {
        "id": "a45-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-07T13:30:51.209000Z",
        "text": "تماس با کریمی — عددش تقریبا 840 تومن در میومد. مایل به تهاتر نبود. قرار شد خبر تایید تهاتر رو بهم بده."
      },
      {
        "id": "a45-l",
        "type": "lose",
        "by": "hadi",
        "date": "2026-09-07T13:30:51.209000Z",
        "text": "شکست — دلیل: عدم تمایل به تهاتر"
      },
      {
        "id": "a45-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-07T07:33:56.495000Z",
        "text": "تماس با کریمی — اوکی نبود با تهاتر. گفتم سرش صحبت کنیم گفت الان بالا سر پروژه ام نیم ساعت یه ساعت دیگه صحبت کنیم"
      }
    ]
  },
  {
    "id": "d47",
    "companyId": "s-baarobandil-shop",
    "requestId": "r1009",
    "value": 8900000,
    "score": 0,
    "owner": "hadi",
    "callCount": 9,
    "createdAt": "2026-05-25T07:00:12.165000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 8900000,
      "commissionPct": 2.0,
      "note": "دو عدد کوله — از لیست (استفاده نشده.)"
    },
    "activities": [
      {
        "id": "a46-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-18T14:01:39.132000Z",
        "text": "تماس با خانم یاغش — راهنمایی گرفت راجع به کمپین بستن"
      },
      {
        "id": "a46-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-03T11:33:53.559000Z",
        "text": "تماس با یاغش — گفت دارم ارسال میکنم امروز میرسه"
      },
      {
        "id": "a46-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-06-03T08:30:00Z",
        "text": "توافق ثبت شد — ۸,۹۰۰,۰۰۰ تومان، کمیسیون ۲٪"
      },
      {
        "id": "a46-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T08:28:15.619000Z",
        "text": "تماس با یاغش — دغدغه ش این بود که رسانه هامون ایندکس نشه به دردمون نمیخوره."
      },
      {
        "id": "a46-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T08:18:27.493000Z",
        "text": "تماس با خانم یاغش — قرار شد براش کمپینی ببندیم که تضمین ایندکس بهش بدیم و همچنین قرار شد من چک بکنم که کمپین قبلیشون رو میتونیم بهشون بدیم یا نه."
      },
      {
        "id": "a46-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-31T07:06:10.791000Z",
        "text": "تماس با یاغش — پشت فرمون بود گفت باهام تماس میگیره یا خواهرش تماس میگیره."
      },
      {
        "id": "a46-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-30T12:51:56.723000Z",
        "text": "تماس با یاغش — گفت یکیش رو نداره و جایگزین بهم پیشنهاد داد."
      }
    ]
  },
  {
    "id": "d48",
    "companyId": "s-mikaland-ir",
    "requestId": "r1009",
    "value": 4830000,
    "score": 0,
    "owner": "hadi",
    "callCount": 8,
    "createdAt": "2026-06-08T11:08:20.578000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 4830000,
      "commissionPct": 2.0,
      "note": "سه عدد کیف — از لیست"
    },
    "activities": [
      {
        "id": "a47-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-06T12:58:55.718000Z",
        "text": "تماس با خانم مستعدی — پیگیری کردم که کمپینش رو فعال کنم یا نه."
      },
      {
        "id": "a47-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-27T14:37:56.344000Z",
        "text": "تماس با خانم مستعدی — گفت باز تهاتر میکنه"
      },
      {
        "id": "a47-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-27T14:37:54.353000Z",
        "text": "تماس با خانم مستعدی — پاسخگو نبودند."
      },
      {
        "id": "a47-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-13T07:57:43.183000Z",
        "text": "تماس با خانم مستعدی — بهش گفتم که کوله ها رسیده"
      },
      {
        "id": "a47-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-06-11T08:30:00Z",
        "text": "توافق ثبت شد — ۴,۸۳۰,۰۰۰ تومان، کمیسیون ۲٪"
      },
      {
        "id": "a47-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-10T08:22:51.643000Z",
        "text": "تماس با خانم مستعدی — پاسخگو نبودند."
      },
      {
        "id": "a47-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-10T06:57:19.497000Z",
        "text": "تماس با خانم مستعدی — پیگیر شدم که موجودی کیف هامون رو بهمون اعلام کنه"
      }
    ]
  },
  {
    "id": "d49",
    "companyId": "s-bangebrand-com",
    "requestId": "r1009",
    "value": 7560000,
    "score": 0,
    "owner": "hadi",
    "callCount": 5,
    "createdAt": "2026-05-24T15:00:00.439000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-07T10:44:04.783000Z",
    "activities": [
      {
        "id": "a48-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T10:44:04.783000Z",
        "text": "تماس با ناصری — گفت چه جنسی میخوای / منم گفتم سر رسانه با آقای قوامی میبندم /"
      },
      {
        "id": "a48-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T10:41:22.806000Z",
        "text": "تماس با قوامی — گفت بهم پیام بده واتس آپ با هم در ارتباط باشیم"
      },
      {
        "id": "a48-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T10:15:02.689000Z",
        "text": "تماس با ناصری — شماره سئوکارش رو گرفتم آقای قوامی"
      },
      {
        "id": "a48-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-24T15:00:03.122000Z",
        "text": "تماس با قوامی — پاسخگو نبودند."
      },
      {
        "id": "a48-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-24T15:00:00.439000Z",
        "text": "تماس با ناصری — گفت رپورتاژ میخواد که انجام بده ولی نگرانه که اینترنت ها قطع بشه و به مشکل بخورن. شماره سئوکارش رو داد که با اون هماهنگ کنیم."
      }
    ]
  },
  {
    "id": "d50",
    "companyId": "s-arian-carpetland-com",
    "requestId": "r1009",
    "value": 7560000,
    "score": 0,
    "owner": "hadi",
    "callCount": 1,
    "createdAt": "2026-07-12T13:16:57.214000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-07-14T13:16:57.214000Z",
    "activities": [
      {
        "id": "a49-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-07-12T13:16:57.214000Z",
        "text": "تماس با اعلایی فر — نمیتونست صحبت کنه قرار شد بعدا باهاش تماس بگیریم."
      }
    ]
  },
  {
    "id": "d51",
    "companyId": "s-atosakala-com",
    "requestId": "r1009",
    "value": 7560000,
    "score": 0,
    "owner": "hadi",
    "callCount": 1,
    "createdAt": "2026-05-24T14:54:58.641000Z",
    "stage": "queued",
    "nextFollowUp": "2026-05-26T14:54:58.641000Z",
    "activities": [
      {
        "id": "a50-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-05-24T14:54:58.641000Z",
        "text": "تماس با رمضانی — رد تماس داد."
      }
    ]
  },
  {
    "id": "d52",
    "companyId": "s-kavianhamafza-com",
    "requestId": "r1010",
    "value": 15368000,
    "score": 0,
    "owner": "hadi",
    "callCount": 10,
    "createdAt": "2026-05-24T13:27:13.752000Z",
    "stage": "won",
    "nextFollowUp": null,
    "winInfo": {
      "value": 15368000,
      "commissionPct": 3.5,
      "note": "دو ست شیرآلات  به مهدی و عرفان فروخته شده — از لیست"
    },
    "activities": [
      {
        "id": "a51-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T12:55:24.881000Z",
        "text": "تماس با شاکرین — بهش اطلاع دادم که کمپین قبلیش رو تمدید زدم میتونه اسکجول کنه که رپورتاژهاش منتشر بشه."
      },
      {
        "id": "a51-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-27T08:22:32.606000Z",
        "text": "تماس با خانم عبدی — پاسخگو نبودند."
      },
      {
        "id": "a51-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-20T08:58:40.672000Z",
        "text": "تماس با خانم عبدی — قرار شد فاکتور رو براش بفرستم ببینه"
      },
      {
        "id": "a51-w",
        "type": "win",
        "by": "hadi",
        "date": "2026-06-13T08:30:00Z",
        "text": "توافق ثبت شد — ۱۵,۳۶۸,۰۰۰ تومان، کمیسیون ۳.۵٪"
      },
      {
        "id": "a51-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-10T14:09:22.451000Z",
        "text": "تماس با خانم شاکرین — سر این که دو ماه اعتبار اضافه داشته باشه حرف زدیم در مورد این که ست سوم رو برای یکی دو ماه دیگه صحبت کنیم. بهش بنر ثابت پیشنهاد بدم."
      },
      {
        "id": "a51-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-08T10:22:36.502000Z",
        "text": "تماس با خانم شاکرین — قرار شد فردا بهم اعلام موجودی بده و بعدش اگه تایید بود برام ارسال کنه"
      },
      {
        "id": "a51-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-06-07T11:00:36.034000Z",
        "text": "تماس با خانم شاکرین — زنگ زدم ببینم کجا میتونیم کالاها رو چک کنیم قرار شد براش بله بفرستم"
      }
    ]
  },
  {
    "id": "d53",
    "companyId": "s-pakhshetehran-com",
    "requestId": "r1010",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 4,
    "createdAt": "2026-04-22T07:20:08.268000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-07T09:14:28.756000Z",
    "activities": [
      {
        "id": "a52-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T09:14:28.756000Z",
        "text": "تماس با جعفری — قرار شد براش تلگرام بفرستم. میگفت وضع کسب و کار طوری نیست که بتونه خیلی خرج کنه ولی بفرست با آقای کمالی صحبت میکنم"
      },
      {
        "id": "a52-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T09:14:25.291000Z",
        "text": "تماس با کمالی — شماره جعفری رو ازش گرفتم"
      },
      {
        "id": "a52-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-04-22T07:20:10.037000Z",
        "text": "تماس با کمالی — گفت بذار با خود آقای جعفری (مسئول تبلیغات) صحبت کنم بهت خبر میدم."
      },
      {
        "id": "a52-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-04-22T07:20:08.268000Z",
        "text": "تماس با جعفری — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d54",
    "companyId": "s-digitarrah-com",
    "requestId": "r1010",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 3,
    "createdAt": "2026-04-22T08:13:33.367000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-10T09:14:37.132000Z",
    "activities": [
      {
        "id": "a53-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-08T09:14:37.132000Z",
        "text": "تماس با تنها — پاسخگو نبودند."
      },
      {
        "id": "a53-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T09:30:21.751000Z",
        "text": "تماس با تنها — قرار شد براش یه سری سایت های با دامین آتوریتی بالا رو بفرستم که چک کنه اگه خواست بیاد بگیره"
      },
      {
        "id": "a53-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-04-22T08:13:33.367000Z",
        "text": "تماس با تنها — ما رو میشناخت به طور کلی هم با همکاری اوکی بود ولی گفت الان کار روی دیجیتال مارکتینگمون رو بستیم."
      }
    ]
  },
  {
    "id": "d55",
    "companyId": "s-luxshir-com",
    "requestId": "r1010",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 2,
    "createdAt": "2026-04-22T08:25:03.740000Z",
    "stage": "contacted",
    "nextFollowUp": "2026-04-24T09:02:49.946000Z",
    "activities": [
      {
        "id": "a54-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-04-22T09:02:49.946000Z",
        "text": "تماس با دانش — پاسخگو نبودند."
      },
      {
        "id": "a54-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-04-22T08:25:03.740000Z",
        "text": "تماس با دانش — شماره آقای نظری رو بهم داد که با ایشون صحبت کنم"
      }
    ]
  },
  {
    "id": "d56",
    "companyId": "s-aratile-com",
    "requestId": "r1010",
    "value": 35800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 1,
    "createdAt": "2026-04-22T07:37:12.216000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-04-24T07:37:12.216000Z",
    "activities": [
      {
        "id": "a55-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-04-22T07:37:12.216000Z",
        "text": "تماس با خانم غفوری — قرار شد براشون پروپوزال ارسال کنیم."
      }
    ]
  },
  {
    "id": "d57",
    "companyId": "s-asfood-co",
    "requestId": "r1011",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 10,
    "createdAt": "2026-07-29T12:00:44.161000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-14T11:19:46.257000Z",
    "activities": [
      {
        "id": "a56-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-12T11:19:46.257000Z",
        "text": "تماس با عرب — باز گفت من جای بدی هستم باهات تماس میگیرم"
      },
      {
        "id": "a56-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-08T09:17:08.006000Z",
        "text": "تماس با عرب — پاسخگو نبودند."
      },
      {
        "id": "a56-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-31T13:55:50.332000Z",
        "text": "تماس با عرب — پاسخگو نبودند."
      },
      {
        "id": "a56-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T13:30:35.551000Z",
        "text": "تماس با عرب — بدون یادداشت"
      },
      {
        "id": "a56-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-22T13:23:06.827000Z",
        "text": "تماس با عرب — دوباره موقعیتش خوب نبود بهش پیامک دادم که خودش باهام تماس بگیره."
      },
      {
        "id": "a56-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T09:02:17.172000Z",
        "text": "تماس با عرب — گفت این هفته خیلی سرش شلوغه. قرار شد بذاریم برای هفته بعدی با هم صحبت کنیم"
      }
    ]
  },
  {
    "id": "d58",
    "companyId": "s-topgolden-co",
    "requestId": "r1011",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 10,
    "createdAt": "2026-08-15T13:39:52.904000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-10-13T09:32:13.762000Z",
    "activities": [
      {
        "id": "a57-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-10-11T09:32:13.762000Z",
        "text": "تماس با خانم کاشانی — بهش تا 30 مهر فرصت دادم"
      },
      {
        "id": "a57-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-22T09:06:38.578000Z",
        "text": "تماس با خانم کاشانی — قرار شد با مدیریت صحبت کنه اگه صلاح میدونست خودش متصل بشه به من که ببینیم چی میتونیم بهش بدیم."
      },
      {
        "id": "a57-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-13T09:53:29.511000Z",
        "text": "تماس با خانم کاشانی — گفت هنوز با مدیریت نتونستیم صحبت کنیم."
      },
      {
        "id": "a57-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T10:14:01.464000Z",
        "text": "تماس با خانم شکرزاده — گفت در مورد بودجه قرار شده مدیریت یه تحقیق داشته باشن و خبر بدن بهمون. گفت دو سه روزه سعی میکنم خبر بدم"
      },
      {
        "id": "a57-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T06:59:05.246000Z",
        "text": "تماس با خانم شکرزاده — پاسخگو نبودند."
      },
      {
        "id": "a57-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-18T07:30:48.490000Z",
        "text": "تماس با خانم شکرزاده — گفت اوکیه با تهاتر. گفتم من مینیمم 200 تومن میخوام گفت باید بره صحبت کنه."
      }
    ]
  },
  {
    "id": "d59",
    "companyId": "s-oil20-ir",
    "requestId": "r1011",
    "value": 101454000,
    "score": 0,
    "owner": "hadi",
    "callCount": 9,
    "createdAt": "2026-08-01T08:05:07.080000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-02T13:55:51.518000Z",
    "activities": [
      {
        "id": "a58-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-31T13:55:51.518000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a58-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-25T09:06:28.771000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a58-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T14:15:37.889000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a58-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-18T10:57:02.798000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      },
      {
        "id": "a58-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-16T07:37:33.958000Z",
        "text": "تماس با اسلامی — قرار شد تا غروب با من تماس بگیره بهم خبرش رو بده"
      },
      {
        "id": "a58-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T08:56:25.536000Z",
        "text": "تماس با اسلامی — پاسخگو نبودند."
      }
    ]
  },
  {
    "id": "d60",
    "companyId": "s-feediico-com",
    "requestId": "r1011",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 8,
    "createdAt": "2026-08-10T09:26:24.643000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-08-26T13:30:33.021000Z",
    "activities": [
      {
        "id": "a59-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T13:30:33.021000Z",
        "text": "تماس با خانم نصیری — گفت جلسه س گفت خبر میده"
      },
      {
        "id": "a59-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T06:59:05.846000Z",
        "text": "تماس با خانم نصیری — پاسخگو نبودند."
      },
      {
        "id": "a59-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-22T13:42:53.975000Z",
        "text": "تماس با خانم نصیری — پاسخگو نبودند."
      },
      {
        "id": "a59-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-22T13:18:54.339000Z",
        "text": "تماس با خانم نصیری — پاسخگو نبودند."
      },
      {
        "id": "a59-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-15T09:12:09.682000Z",
        "text": "تماس با خانم نصیری — گفت با مدیریت هنوز صحبت نکرده. قرار شد تا یه هفته دیگه خبر بده بهم"
      },
      {
        "id": "a59-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-10T09:37:21.067000Z",
        "text": "تماس با خانم نصیری — گفت با مدیریت یه چک کنم بهتون خبر بدم."
      }
    ]
  },
  {
    "id": "d61",
    "companyId": "s-tabiatsabz-ir",
    "requestId": "r1011",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 7,
    "createdAt": "2026-08-15T09:12:11.076000Z",
    "stage": "negotiating",
    "nextFollowUp": "2026-09-28T10:45:24.723000Z",
    "activities": [
      {
        "id": "a60-5",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-26T10:45:24.723000Z",
        "text": "تماس با خانم رادفر — درگیر لانچ محصول هستن"
      },
      {
        "id": "a60-4",
        "type": "call",
        "by": "hadi",
        "date": "2026-09-05T10:54:10.985000Z",
        "text": "تماس با خانم رادفر — گفت توی کمپین هستن و احتمالا تا آخر شهریور سرشون شلوغه قرار شد من آخر شهریور بهشون برگردم ولی خودش هم توی این بازه گفت پیگیری میکنه"
      },
      {
        "id": "a60-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T13:15:46.615000Z",
        "text": "تماس با خانم رادفر — گفت پروپوزال بفرست ببینیم شرایط چطوریه"
      },
      {
        "id": "a60-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T12:20:02.033000Z",
        "text": "تماس با خانم رادفر — پاسخگو نبودند."
      },
      {
        "id": "a60-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-24T12:20:00.538000Z",
        "text": "تماس با خانم عابدین پور — پاسخگو نبودند."
      },
      {
        "id": "a60-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-23T13:47:58.231000Z",
        "text": "تماس با صادقی — بدون یادداشت"
      }
    ]
  },
  {
    "id": "d62",
    "companyId": "s-borooje-com",
    "requestId": "r1011",
    "value": 78800000,
    "score": 0,
    "owner": "hadi",
    "callCount": 4,
    "createdAt": "2026-08-01T11:34:35.061000Z",
    "stage": "lost",
    "nextFollowUp": null,
    "loseInfo": {
      "reason": "فقط نقدی کار می‌کنند",
      "note": "گفت ماکسیمم 20 تومن میتونم بهش گفتم مدیرم میگه اگه بخوایم غیرنقدی کار کنیم مینیمم 100 تومن میتونیم کار کنیم."
    },
    "activities": [
      {
        "id": "a61-3",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-08T09:15:41.882000Z",
        "text": "تماس با خانم معصومی — گفت ماکسیمم 20 تومن میتونم بهش گفتم مدیرم میگه اگه بخوایم غیرنقدی کار کنیم مینیمم 100 تومن میتونیم کار کنیم."
      },
      {
        "id": "a61-l",
        "type": "lose",
        "by": "hadi",
        "date": "2026-08-08T09:15:41.882000Z",
        "text": "شکست — دلیل: فقط نقدی کار می‌کنند"
      },
      {
        "id": "a61-2",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T10:59:02.738000Z",
        "text": "تماس با خانم معصومی — گفت فردا مدیریت میاد خبر میدم."
      },
      {
        "id": "a61-1",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-05T08:22:57.196000Z",
        "text": "تماس با خانم معصومی — پاسخگو نبودند."
      },
      {
        "id": "a61-0",
        "type": "call",
        "by": "hadi",
        "date": "2026-08-01T11:34:35.061000Z",
        "text": "تماس با خانم معصومی — قرار شد براش واتس آپ بفرستیم که ببینه چطوری میتونیم کار کنیم (با مدیریت قرار شد صحبت کنه)"
      }
    ]
  }
];

export const SAMPLE_TITLE_SUGGESTIONS: string[] = [
  "میکروفون",
  "ظروف پلاستیکی",
  "پمپ آب",
  "اکانت هوش مصنوعی",
  "روغن",
  "تور خارجی",
  "پارتیشن شیشه ای",
  "صندلی",
  "پنجره دو جداره",
  "میکروفون و اسپیکر",
  "فینگر فود",
  "اسپرسوساز",
  "ماربل شیت",
  "کارت گرافیک",
  "گوشت",
  "نبات"
];

export const SAMPLE_REQUESTS: BarterRequest[] = RAW_REQUESTS.map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));

export const SAMPLE_DEALS: Deal[] = RAW_DEALS.map((d) => ({
  ...d,
  createdAt: new Date(d.createdAt),
  nextFollowUp: d.nextFollowUp ? new Date(d.nextFollowUp) : null,
  activities: d.activities.map((a) => ({ ...a, date: new Date(a.date) })),
}));
