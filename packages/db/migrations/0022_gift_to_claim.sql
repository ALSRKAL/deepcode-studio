ALTER TABLE "app_notices" ADD COLUMN "gift_plan_id" text REFERENCES "plans"("id");
--> statement-breakpoint
ALTER TABLE "app_notices" ADD COLUMN "gift_days" integer;
--> statement-breakpoint
ALTER TABLE "app_notices" ADD COLUMN "claimed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "app_notices" ADD CONSTRAINT "app_notices_gift_ck" CHECK ("gift_plan_id" IS NULL OR ("user_id" IS NOT NULL AND "gift_days" BETWEEN 1 AND 365));
