DROP INDEX "channel_agents_channel_agent_unique";--> statement-breakpoint
DROP INDEX "conversation_reads_user_target_unique";--> statement-breakpoint
DROP INDEX "token_windows_user_kind_unique";--> statement-breakpoint
DROP INDEX "usage_counters_user_day_unique";--> statement-breakpoint
ALTER TABLE "channel_agents" ADD CONSTRAINT "channel_agents_channel_id_agent_id_pk" PRIMARY KEY("channel_id","agent_id");--> statement-breakpoint
ALTER TABLE "conversation_reads" ADD CONSTRAINT "conversation_reads_user_email_kind_target_id_pk" PRIMARY KEY("user_email","kind","target_id");--> statement-breakpoint
ALTER TABLE "token_windows" ADD CONSTRAINT "token_windows_user_email_kind_pk" PRIMARY KEY("user_email","kind");--> statement-breakpoint
ALTER TABLE "usage_counters" ADD CONSTRAINT "usage_counters_user_email_day_pk" PRIMARY KEY("user_email","day");