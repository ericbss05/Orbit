CREATE TABLE "usage_counters" (
	"user_email" text NOT NULL,
	"day" varchar(10) NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"routines" integer DEFAULT 0 NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"plans" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "usage_counters" ADD CONSTRAINT "usage_counters_user_email_users_email_fk" FOREIGN KEY ("user_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "usage_counters_user_day_unique" ON "usage_counters" USING btree ("user_email","day");