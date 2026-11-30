# افزونهٔ وب OpenRouter در مسیر کشف فعال

**مسیر عملیاتی (پروفایل استاندارد):** `searchWithAiModel` → `chatJsonDetailed` با `plugins: [{ id: "web", max_results: N }]`.

**شواهد از کد:** `apps/api/src/discovery/aisearch.ts` (خط فراخوانی `plugins`).

**پارامتر ارسالی از تریبون:** فقط `{ id: "web", max_results: N }` — بدون `engine` (رفتار پیش‌فرض OpenRouter = auto).

**موتور واقعی جست‌وجو (شواهد مستند OpenRouter، ۲۰۲۶):**

| حالت | موتور |
|------|--------|
| `engine` نامشخص + مدل Google با **native web search** پشتیبانی‌شده | جست‌وجوی بومی همان ارائه‌دهنده (برای خانوادهٔ Gemini 3+ در مستند فعلی ذکر شده) |
| `engine` نامشخص + مدل بدون native (از جمله بسیاری از مدل‌های قدیمی‌تر) | **Exa** (`auto` → fallback) |
| صریح `engine: "native"` | فقط native؛ بدون جایگزین |
| صریح `engine: "exa"` | Exa |

برای **`google/gemini-2.5-flash`** (پروفایل استاندارد فعلی): در مستند OpenRouter، native صریحاً برای **Gemini 3** فهرست شده است؛ **۲.۵ Flash احتمالاً مسیر Exa** است مگر OpenRouter در پشت‌صحنه grounding دیگری بدهد. این را از داخل repo **قطعی نمی‌توان ثابت کرد** — فقط با مشاهدهٔ پاسخ/API (مثلاً هزینهٔ خط «web» یا metadata) یا تأیید پشتیبانی OpenRouter.

**قطعی از repo:** Serper/SerpAPI در این مسیر استفاده **نمی‌شود**؛ فقط افزونهٔ OpenRouter. Serper برای `sources.google` یا SEO جداست.

**تأیید درخواست:** تست `aisearch.test.ts` — `plugins: [{ id: "web", max_results: 8 }]`.