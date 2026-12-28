CREATE TABLE "automations" (
	"id" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"last_run_at" timestamp with time zone,
	"ok" boolean,
	"detail" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "reminded_at" timestamp with time zone;