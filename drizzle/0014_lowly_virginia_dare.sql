CREATE TABLE "conversation_reads" (
	"user_email" text NOT NULL,
	"kind" varchar(10) NOT NULL,
	"target_id" varchar NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversation_reads" ADD CONSTRAINT "conversation_reads_user_email_users_email_fk" FOREIGN KEY ("user_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_reads_user_target_unique" ON "conversation_reads" USING btree ("user_email","kind","target_id");