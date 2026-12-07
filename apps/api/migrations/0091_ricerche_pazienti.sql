-- Le ricerche dei pazienti salvate dal medico, con i criteri scritti da lui (D294, D392): nome e criteri, non i risultati.
CREATE TABLE "saved_patient_search" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"criteria" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_patient_search_user_name" UNIQUE("user_id","name"),
	CONSTRAINT "saved_patient_search_shape" CHECK (length(trim("saved_patient_search"."name")) between 1 and 100 and jsonb_typeof("saved_patient_search"."criteria") = 'object')
);
--> statement-breakpoint
ALTER TABLE "saved_patient_search" ADD CONSTRAINT "saved_patient_search_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_patient_search" ADD CONSTRAINT "saved_patient_search_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;