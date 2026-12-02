-- Project tasks become Team Management tasks of their project (in no phase yet): to do and in
-- progress as they were, done as confirmed. The project's owner, if any, is named as who gave them.
INSERT INTO "team_tasks" ("title", "assignee_id", "created_by_name", "requester", "priority", "due_date", "status", "progress", "project_id", "done_at", "confirmed_at", "created_at", "updated_at")
SELECT pt."title", pt."assignee_id", COALESCE(u."name", 'Projects'), 'it_manager', 'medium', pt."due_date",
  CASE pt."status" WHEN 'done' THEN 'confirmed' ELSE pt."status" END,
  CASE pt."status" WHEN 'done' THEN 100 ELSE 0 END,
  pt."project_id",
  CASE WHEN pt."status" = 'done' THEN pt."updated_at" END,
  CASE WHEN pt."status" = 'done' THEN pt."updated_at" END,
  pt."created_at", pt."updated_at"
FROM "project_tasks" pt
JOIN "projects" p ON p."id" = pt."project_id"
LEFT JOIN "users" u ON u."id" = p."owner_id"
ORDER BY pt."id";--> statement-breakpoint
DROP TABLE "project_tasks" CASCADE;
