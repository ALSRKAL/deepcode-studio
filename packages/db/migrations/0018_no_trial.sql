-- No 24-hour trial any more (owner decision 2026-12-28). Its rows move to the permanent
-- Free plan, then the plan itself goes, unless a payment still points at it.
UPDATE "subscriptions" SET "plan_id" = 'free', "status" = CASE WHEN "status" = 'trialing' THEN 'active'::subscription_status ELSE "status" END, "updated_at" = now()
WHERE "plan_id" = 'trial' AND EXISTS (SELECT 1 FROM "plans" WHERE "id" = 'free');
--> statement-breakpoint
UPDATE "plans" SET "is_public" = false WHERE "id" = 'trial';
--> statement-breakpoint
DELETE FROM "plans" p WHERE p."id" = 'trial'
  AND NOT EXISTS (SELECT 1 FROM "subscriptions" s WHERE s."plan_id" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "upi_payments" u WHERE u."plan_id" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "billing_sessions" b WHERE b."plan_id" = p."id");
