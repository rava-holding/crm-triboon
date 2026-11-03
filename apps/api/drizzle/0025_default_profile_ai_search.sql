-- پروفایل پیش‌فرض (فقط همان): فقط جست‌وجوی هوش مصنوعی روشن با یک مدل ارزان؛ بقیه‌ی منبع‌ها خاموش.
-- فقط پروفایلی که هنوز با منبع هوش مصنوعی آشنا نشده (کلید ai ندارد) تغییر می‌کند؛ پروفایل‌های دیگر دست‌نخورده می‌مانند.
UPDATE "scoring_profiles"
SET "config" = jsonb_set(
      "config", '{sources}',
      coalesce("config"->'sources', '{}'::jsonb) || '{"torob": false, "emalls": false, "google": false, "web": false, "custom": false, "ai": true, "aiModels": ["google/gemini-2.5-flash"]}'::jsonb
    ),
    "version" = "version" + 1,
    "updated_at" = now()
WHERE "is_default" = true AND ("config"->'sources'->>'ai') IS NULL;
