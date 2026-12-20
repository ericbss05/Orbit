CREATE TABLE "channel_agents" (
	"channel_id" varchar NOT NULL,
	"agent_id" varchar NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "channel_chat_history" (
	"id" varchar PRIMARY KEY NOT NULL,
	"channel_id" varchar NOT NULL,
	"user_email" text NOT NULL,
	"timezone" varchar(128),
	"messages" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "channels" (
	"id" varchar PRIMARY KEY NOT NULL,
	"user_email" text NOT NULL,
	"name" varchar NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "channel_agents" ADD CONSTRAINT "channel_agents_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_agents" ADD CONSTRAINT "channel_agents_agent_id_agentConfig_agentId_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agentConfig"("agentId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_chat_history" ADD CONSTRAINT "channel_chat_history_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_chat_history" ADD CONSTRAINT "channel_chat_history_user_email_users_email_fk" FOREIGN KEY ("user_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channels" ADD CONSTRAINT "channels_user_email_users_email_fk" FOREIGN KEY ("user_email") REFERENCES "public"."users"("email") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "channel_agents_channel_agent_unique" ON "channel_agents" USING btree ("channel_id","agent_id");--> statement-breakpoint
CREATE INDEX "channel_agents_agent_idx" ON "channel_agents" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "channel_chat_history_channel_unique" ON "channel_chat_history" USING btree ("channel_id");--> statement-breakpoint
CREATE INDEX "channels_user_idx" ON "channels" USING btree ("user_email");