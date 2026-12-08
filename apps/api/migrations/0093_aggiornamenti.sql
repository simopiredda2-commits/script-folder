CREATE TABLE "service_announcement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"show_from" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"author" text NOT NULL,
	CONSTRAINT "service_announcement_kind" CHECK ("service_announcement"."kind" in ('maintenance', 'change')),
	CONSTRAINT "service_announcement_window" CHECK (("service_announcement"."kind" = 'maintenance') = ("service_announcement"."ends_at" is not null)
        and ("service_announcement"."ends_at" is null or "service_announcement"."ends_at" > "service_announcement"."starts_at")
        and "service_announcement"."show_from" <= "service_announcement"."starts_at"),
	CONSTRAINT "service_announcement_text" CHECK (length("service_announcement"."text") between 1 and 400)
);
--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "release_notes_seen" text;--> statement-breakpoint
CREATE INDEX "service_announcement_starts" ON "service_announcement" USING btree ("starts_at");