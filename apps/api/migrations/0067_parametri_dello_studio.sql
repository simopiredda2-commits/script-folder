CREATE TABLE "studio_measure_setting" (
	"studio_id" uuid NOT NULL,
	"measure" text NOT NULL,
	"unit" text NOT NULL,
	"min_value" numeric(7, 2),
	"max_value" numeric(7, 2),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "studio_measure_setting_studio_id_measure_pk" PRIMARY KEY("studio_id","measure"),
	CONSTRAINT "studio_measure_setting_min" CHECK ("studio_measure_setting"."min_value" is null or "studio_measure_setting"."min_value" > 0),
	CONSTRAINT "studio_measure_setting_max" CHECK ("studio_measure_setting"."max_value" is null or "studio_measure_setting"."max_value" > 0),
	CONSTRAINT "studio_measure_setting_order" CHECK ("studio_measure_setting"."min_value" is null or "studio_measure_setting"."max_value" is null or "studio_measure_setting"."min_value" < "studio_measure_setting"."max_value")
);
--> statement-breakpoint
ALTER TABLE "studio_measure_setting" ADD CONSTRAINT "studio_measure_setting_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;