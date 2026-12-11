CREATE TABLE "chat_attachment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"media_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"content" "bytea" NOT NULL,
	CONSTRAINT "chat_attachment_form" CHECK ("chat_attachment"."media_type" in ('application/pdf', 'image/jpeg', 'image/png')
        and "chat_attachment"."size_bytes" > 0 and "chat_attachment"."size_bytes" = octet_length("chat_attachment"."content"))
);
--> statement-breakpoint
CREATE TABLE "chat_conversation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" text NOT NULL,
	"kind" text NOT NULL,
	"studio_id" uuid,
	"aft_id" uuid,
	"name" text,
	"pair_key" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_conversation_form" CHECK ((("chat_conversation"."scope" = 'studio' and "chat_conversation"."studio_id" is not null and "chat_conversation"."aft_id" is null)
          or ("chat_conversation"."scope" = 'aft' and "chat_conversation"."aft_id" is not null and "chat_conversation"."studio_id" is null))
        and "chat_conversation"."kind" in ('tutti', 'due', 'gruppo')
        and ("chat_conversation"."kind" = 'gruppo') = ("chat_conversation"."name" is not null)
        and ("chat_conversation"."name" is null or char_length("chat_conversation"."name") between 1 and 80)
        and ("chat_conversation"."kind" = 'due') = ("chat_conversation"."pair_key" is not null)
        and ("chat_conversation"."kind" = 'tutti') = ("chat_conversation"."created_by" is null))
);
--> statement-breakpoint
CREATE TABLE "chat_member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"added_by" uuid,
	CONSTRAINT "chat_member_dates" CHECK ("chat_member"."left_at" is null or "chat_member"."left_at" >= "chat_member"."joined_at")
);
--> statement-breakpoint
CREATE TABLE "chat_message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"author_user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"patient_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	CONSTRAINT "chat_message_form" CHECK (char_length("chat_message"."body") <= 4000
        and ("chat_message"."withdrawn_at" is null or ("chat_message"."body" = '' and "chat_message"."patient_id" is null))
        and ("chat_message"."edited_at" is null or "chat_message"."edited_at" >= "chat_message"."created_at")
        and ("chat_message"."withdrawn_at" is null or "chat_message"."withdrawn_at" >= "chat_message"."created_at"))
);
--> statement-breakpoint
CREATE TABLE "chat_presence" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_read" (
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"read_until" timestamp with time zone NOT NULL,
	CONSTRAINT "chat_read_conversation_id_user_id_pk" PRIMARY KEY("conversation_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "chat_attachment" ADD CONSTRAINT "chat_attachment_message_id_chat_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."chat_message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_studio_id_studio_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studio"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_aft_id_aft_id_fk" FOREIGN KEY ("aft_id") REFERENCES "public"."aft"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_conversation" ADD CONSTRAINT "chat_conversation_created_by_app_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_member" ADD CONSTRAINT "chat_member_conversation_id_chat_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_member" ADD CONSTRAINT "chat_member_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_member" ADD CONSTRAINT "chat_member_added_by_app_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_conversation_id_chat_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_author_user_id_app_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_patient_id_patient_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patient"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_presence" ADD CONSTRAINT "chat_presence_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_read" ADD CONSTRAINT "chat_read_conversation_id_chat_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."chat_conversation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_read" ADD CONSTRAINT "chat_read_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_attachment_message_id_index" ON "chat_attachment" USING btree ("message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversation_studio_all" ON "chat_conversation" USING btree ("studio_id") WHERE "chat_conversation"."scope" = 'studio' and "chat_conversation"."kind" = 'tutti';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversation_aft_all" ON "chat_conversation" USING btree ("aft_id") WHERE "chat_conversation"."scope" = 'aft' and "chat_conversation"."kind" = 'tutti';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversation_studio_pair" ON "chat_conversation" USING btree ("studio_id","pair_key") WHERE "chat_conversation"."scope" = 'studio' and "chat_conversation"."kind" = 'due';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_conversation_aft_pair" ON "chat_conversation" USING btree ("aft_id","pair_key") WHERE "chat_conversation"."scope" = 'aft' and "chat_conversation"."kind" = 'due';--> statement-breakpoint
CREATE INDEX "chat_member_user_id_index" ON "chat_member" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_member_open" ON "chat_member" USING btree ("conversation_id","user_id") WHERE "chat_member"."left_at" is null;--> statement-breakpoint
CREATE INDEX "chat_message_conversation_id_created_at_index" ON "chat_message" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "chat_message_created_at_index" ON "chat_message" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "chat_message_patient_id_index" ON "chat_message" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "chat_read_user_id_index" ON "chat_read" USING btree ("user_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION mmg_chat_message_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'Un messaggio ritirato non cambia più';
  END IF;
  IF (NEW.id, NEW.conversation_id, NEW.author_user_id, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.conversation_id, OLD.author_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'Autore, conversazione e ora di un messaggio non cambiano';
  END IF;
  IF NEW.withdrawn_at IS NULL THEN
    IF NEW.patient_id IS DISTINCT FROM OLD.patient_id THEN
      RAISE EXCEPTION 'Il paziente collegato a un messaggio non cambia';
    END IF;
    IF NEW.body IS DISTINCT FROM OLD.body AND NEW.edited_at IS NOT DISTINCT FROM OLD.edited_at THEN
      RAISE EXCEPTION 'Un messaggio modificato porta l''ora della modifica';
    END IF;
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER chat_message_guard BEFORE UPDATE ON chat_message FOR EACH ROW EXECUTE FUNCTION mmg_chat_message_guard();--> statement-breakpoint
CREATE OR REPLACE FUNCTION mmg_chat_member_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.conversation_id, NEW.user_id, NEW.joined_at, NEW.added_by)
     IS DISTINCT FROM (OLD.id, OLD.conversation_id, OLD.user_id, OLD.joined_at, OLD.added_by)
     OR OLD.left_at IS NOT NULL THEN
    RAISE EXCEPTION 'Di un partecipante cambia solo l''uscita, una volta';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER chat_member_guard BEFORE UPDATE ON chat_member FOR EACH ROW EXECUTE FUNCTION mmg_chat_member_guard();--> statement-breakpoint
CREATE TRIGGER chat_conversation_immutable BEFORE UPDATE ON chat_conversation FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Una conversazione non si modifica');--> statement-breakpoint
CREATE TRIGGER chat_attachment_immutable BEFORE UPDATE ON chat_attachment FOR EACH ROW EXECUTE FUNCTION mmg_forbid_change('Un allegato della chat non si modifica');
