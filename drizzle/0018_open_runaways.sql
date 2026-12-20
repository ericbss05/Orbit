ALTER TABLE "channels" ADD COLUMN "e2b_sandbox_id" varchar;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "e2b_sandbox_status" varchar(32) DEFAULT 'inactive';--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "e2b_last_active_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "e2b_paused_at" timestamp with time zone;