CREATE TABLE "token_windows" (
	"user_email" text NOT NULL,
	"kind" varchar(10) NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"tokens" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "token_windows" ADD CONSTRAINT "token_windows_user_email_users_email_fk" FOREIGN KEY ("user_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "token_windows_user_kind_unique" ON "token_windows" USING btree ("user_email","kind");