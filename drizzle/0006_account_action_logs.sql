CREATE TABLE "account_action_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"account_login" text NOT NULL,
	"action" text NOT NULL,
	"outcome" text DEFAULT 'started' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "account_action_logs_created_idx" ON "account_action_logs" USING btree ("created_at","id");