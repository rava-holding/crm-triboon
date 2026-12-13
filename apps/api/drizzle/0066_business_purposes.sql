-- هدف‌های نیاز اکنون نام کسب‌وکارها/برندهای گروه است. سه هدف قبلی غیرفعال می‌شوند (نیازهای قدیمی‌شان دست‌نخورده می‌ماند).
UPDATE "request_purposes" SET "active" = false WHERE "key" IN ('internal_need', 'revenue', 'personal');--> statement-breakpoint
INSERT INTO "request_purposes" ("key", "label", "sort_order") VALUES
	('biz-triboon-daily', 'تریبون (روزمره)', 11),
	('biz-triboon-media', 'تریبون (مدیا)', 12),
	('biz-triboon-gift', 'تریبون (هدیه)', 13),
	('biz-talajat', 'طلاجات', 14),
	('biz-koosha-kala', 'کوشا کالا', 15),
	('biz-gap-gpt', 'گپ جی پی تی', 16),
	('biz-media-factory', 'مدیا فکتوری', 17),
	('biz-araco', 'آراکو', 18)
ON CONFLICT DO NOTHING;
