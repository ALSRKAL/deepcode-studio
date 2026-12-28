-- Prices approved by the owner on 2026-12-28. A price the owner changed by hand meanwhile stays.
UPDATE "plans" SET "price_cents" = 34900, "updated_at" = now() WHERE "id" = 'starter-monthly' AND "currency" = 'INR' AND "price_cents" = 29900;
--> statement-breakpoint
UPDATE "plans" SET "price_cents" = 89900, "updated_at" = now() WHERE "id" = 'pro-monthly' AND "currency" = 'INR' AND "price_cents" = 79900;
--> statement-breakpoint
-- Yemen has one price, on the Sana'a rate.
DELETE FROM "price_regions" WHERE "id" = 'YE_ADEN';
--> statement-breakpoint
UPDATE "price_regions" SET "id" = 'YE' WHERE "id" = 'YE_SANAA';
--> statement-breakpoint
-- Starting rates, so every country has a price before the first automatic reading replaces them.
UPDATE "price_regions" SET "per_usd" = CASE "id" WHEN 'IN' THEN 93 WHEN 'SA' THEN 3.75 WHEN 'YE' THEN 535 ELSE 1 END WHERE "per_usd" IS NULL;
--> statement-breakpoint
UPDATE "price_regions" SET "enabled" = true, "updated_at" = now() WHERE "id" IN ('SA', 'YE', 'WORLD');
