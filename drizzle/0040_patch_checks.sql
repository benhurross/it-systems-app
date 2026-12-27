CREATE TABLE "patch_checks" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "patch_checks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"check_date" date,
	"server" text NOT NULL,
	"asset_id" integer,
	"updates_found" boolean,
	"details" text DEFAULT '' NOT NULL,
	"backup_verified" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"reboot_required" text,
	"post_check" text,
	"evidence" text DEFAULT '' NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "patch_checks" ADD CONSTRAINT "patch_checks_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patch_checks_check_date_index" ON "patch_checks" USING btree ("check_date");--> statement-breakpoint
CREATE INDEX "patch_checks_server_index" ON "patch_checks" USING btree ("server");