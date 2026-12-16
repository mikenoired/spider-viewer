CREATE TYPE "public"."complaint_category" AS ENUM('complaint', 'suggestion');--> statement-breakpoint
ALTER TABLE "complaints" ADD COLUMN "category" "complaint_category" DEFAULT 'complaint' NOT NULL;--> statement-breakpoint
ALTER TABLE "complaints" ALTER COLUMN "category" DROP DEFAULT;