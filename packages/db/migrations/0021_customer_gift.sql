ALTER TABLE "users" ADD COLUMN "is_vip" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "app_notices" ADD COLUMN "user_id" uuid REFERENCES "users"("id") ON DELETE cascade;
