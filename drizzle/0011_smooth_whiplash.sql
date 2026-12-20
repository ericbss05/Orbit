CREATE TABLE "attachments" (
	"id" varchar PRIMARY KEY NOT NULL,
	"user_email" text NOT NULL,
	"agent_id" varchar,
	"source" varchar(16) NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"mime" varchar(255) NOT NULL,
	"size" integer NOT NULL,
	"kind" varchar(16) NOT NULL,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"transcript" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_user_email_users_email_fk" FOREIGN KEY ("user_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_user_idx" ON "attachments" USING btree ("user_email","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_key_unique" ON "attachments" USING btree ("key");