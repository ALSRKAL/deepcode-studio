CREATE TABLE "app_control" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"disabled" text[] DEFAULT '{}'::text[] NOT NULL,
	"agent_note" text DEFAULT '' NOT NULL,
	"testers" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_control_one_row" CHECK ("id" = 1)
);
--> statement-breakpoint
INSERT INTO "app_control" ("id") VALUES (1);
--> statement-breakpoint
CREATE TABLE "app_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"text_ar" text NOT NULL,
	"text_en" text NOT NULL,
	"tone" text DEFAULT 'info' NOT NULL,
	"link_path" text,
	"ends_at" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "light_updates" (
	"id" text PRIMARY KEY NOT NULL,
	"sequence" integer NOT NULL,
	"base_version" text NOT NULL,
	"manifest_url" text NOT NULL,
	"signature_url" text NOT NULL,
	"archive_url" text NOT NULL,
	"size_bytes" bigint DEFAULT 0 NOT NULL,
	"notes_en" text,
	"notes_ar" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"percent" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "light_updates_sequence_uq" ON "light_updates" USING btree ("sequence");
--> statement-breakpoint
CREATE INDEX "light_updates_base_idx" ON "light_updates" USING btree ("base_version","status");
