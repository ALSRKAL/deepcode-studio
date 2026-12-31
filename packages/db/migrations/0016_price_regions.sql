CREATE TABLE "price_regions" (
	"id" text PRIMARY KEY NOT NULL,
	"currency" text NOT NULL,
	"per_usd" double precision,
	"markup_pct" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"auto_rate" boolean DEFAULT true NOT NULL,
	"rate_date" text,
	"rate_error" text,
	"checked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_regions_rate_ck" CHECK ("price_regions"."per_usd" is null or "price_regions"."per_usd" > 0),
	CONSTRAINT "price_regions_markup_ck" CHECK ("price_regions"."markup_pct" between 0 and 200)
);
--> statement-breakpoint
-- Every region starts switched off: the site keeps showing the INR price until the owner turns one on.
INSERT INTO "price_regions" ("id", "currency", "per_usd", "markup_pct", "enabled", "auto_rate") VALUES
	('IN', 'INR', NULL, 0, true, true),
	('SA', 'SAR', NULL, 30, false, true),
	('YE_SANAA', 'YER', NULL, 20, false, true),
	('YE_ADEN', 'YER', NULL, 20, false, true),
	('WORLD', 'USD', 1, 0, false, false)
ON CONFLICT ("id") DO NOTHING;
