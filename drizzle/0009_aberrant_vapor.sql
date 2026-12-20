CREATE TABLE "agent_plans" (
	"id" varchar PRIMARY KEY NOT NULL,
	"agent_id" varchar NOT NULL,
	"user_email" text NOT NULL,
	"channel_id" varchar,
	"timezone" varchar(128),
	"title" text NOT NULL,
	"goal" text NOT NULL,
	"steps" jsonb NOT NULL,
	"status" varchar(32) DEFAULT 'pending_approval' NOT NULL,
	"step_results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "agent_plans" ADD CONSTRAINT "agent_plans_agent_id_agentConfig_agentId_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agentConfig"("agentId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_plans" ADD CONSTRAINT "agent_plans_user_email_users_email_fk" FOREIGN KEY ("user_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_plans_user_status_idx" ON "agent_plans" USING btree ("user_email","status");--> statement-breakpoint
CREATE INDEX "agent_plans_agent_idx" ON "agent_plans" USING btree ("agent_id");