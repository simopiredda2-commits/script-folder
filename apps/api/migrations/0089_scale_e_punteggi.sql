-- Scale e punteggi come moduli che compila il medico (D383, D390): la scala del catalogo e le risposte.
ALTER TABLE "examination_detail" ADD COLUMN "scale_key" text;--> statement-breakpoint
ALTER TABLE "examination_detail" ADD COLUMN "scale_version" text;--> statement-breakpoint
ALTER TABLE "examination_detail" ADD COLUMN "answers" jsonb;--> statement-breakpoint
ALTER TABLE "examination_detail" ADD CONSTRAINT "examination_detail_scale_form" CHECK (num_nonnulls("examination_detail"."scale_key", "examination_detail"."scale_version", "examination_detail"."answers") in (0, 3)
        and ("examination_detail"."scale_key" is null or ("examination_detail"."scale" is not null and "examination_detail"."score" ~ '^[0-9]{1,3}$'))
        and ("examination_detail"."answers" is null or jsonb_typeof("examination_detail"."answers") = 'object'));