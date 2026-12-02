ALTER TABLE "team_tasks" ADD COLUMN "group_id" text;--> statement-breakpoint
CREATE INDEX "team_tasks_group_id_index" ON "team_tasks" USING btree ("group_id");