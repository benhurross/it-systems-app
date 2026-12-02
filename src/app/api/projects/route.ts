import { projectCreate } from "@/lib/schemas";
import { body, handler, requireUser } from "@/server/http";
import { createProject, listProjects } from "@/server/services/projects";

/** The projects one may see: all, for an Admin; else those one owns or has a task in. */
export const GET = handler(async () => listProjects(await requireUser("it")));

/** A new project, with its phases: Admins only. */
export const POST = handler(async (req) => {
  const user = await requireUser("manager");
  return createProject(await body(req, projectCreate), user);
});
