CREATE TYPE "public"."complaint_status" AS ENUM('new', 'in_progress', 'done', 'irrelevant');--> statement-breakpoint
CREATE TABLE "complaint_images" (
	"id" serial PRIMARY KEY NOT NULL,
	"complaint_id" integer NOT NULL,
	"mime_type" text NOT NULL,
	"data" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "complaints" (
	"id" serial PRIMARY KEY NOT NULL,
	"text" text NOT NULL,
	"author_id" uuid NOT NULL,
	"author_name" text NOT NULL,
	"status" "complaint_status" DEFAULT 'new' NOT NULL,
	"viewed_by_id" uuid,
	"viewed_by_name" text,
	"viewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "complaint_images" ADD CONSTRAINT "complaint_images_complaint_id_complaints_id_fk" FOREIGN KEY ("complaint_id") REFERENCES "public"."complaints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_viewed_by_id_users_id_fk" FOREIGN KEY ("viewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "complaint_images_complaint_id_idx" ON "complaint_images" USING btree ("complaint_id");--> statement-breakpoint
CREATE INDEX "complaints_viewed_at_idx" ON "complaints" USING btree ("viewed_at");