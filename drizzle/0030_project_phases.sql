CREATE TABLE "project_phases" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_phases_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_id" integer NOT NULL,
	"name" text NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"start_date" date,
	"end_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "team_tasks" DROP CONSTRAINT "team_tasks_project_id_projects_id_fk";
--> statement-breakpoint
ALTER TABLE "team_tasks" ADD COLUMN "phase_id" integer;--> statement-breakpoint
ALTER TABLE "team_tasks" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "project_phases" ADD CONSTRAINT "project_phases_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_phases_project_id_index" ON "project_phases" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_phase_id_project_phases_id_fk" FOREIGN KEY ("phase_id") REFERENCES "public"."project_phases"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_tasks" ADD CONSTRAINT "team_tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_tasks_project_id_index" ON "team_tasks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "team_tasks_phase_id_index" ON "team_tasks" USING btree ("phase_id");