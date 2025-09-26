import { NextRequest } from "next/server";
import { createScoroClient } from "@/lib/scoroClient";

type Payload = {
  items: Array<{
    spaceId: string;
    spaceName: string;
    listId: string;
    listName: string;
    taskId: string;
    taskName: string;
  }>;
};

export async function POST(req: NextRequest) {
  // Placeholder scaffold for Scoro task creation.
  // Expected body: { items: [{ spaceId, spaceName, listId, listName, taskId, taskName }] }
  try {
    // Initialize Scoro client (throws if env missing)
    const scoro = createScoroClient();

    const body = (await req.json()) as Payload;
    const items = body.items || [];

    // In a real implementation, we would:
    // 1) For each item, map to Scoro project (by ClickUp space custom field)
    // 2) Create Scoro task with title "taskName [listName]"
    // 3) Avoid duplicates by storing ClickUp Task ID in a custom field

    // Configuration
    const CUSTOM_FIELD_TASK =
      process.env.SCORO_CF_CLICKUP_TASK_ID || "ClickUp_Task_ID";
    const CUSTOM_FIELD_SPACE =
      process.env.SCORO_CF_CLICKUP_SPACE_ID || "ClickUp_Space_ID";

    // We need to map incoming items to projects (by ClickUp space custom field) and create tasks if missing.
    type Project = {
      id: string;
      name: string;
      custom_fields?: Array<{ name: string; value: string }>;
    };
    type ListResp =
      | { data?: { projects?: Project[] } }
      | { projects?: Project[] }
      | any;
    const listResp = (await scoro.post<ListResp>("projects/list", {})) || {};
    const projects: Project[] =
      listResp?.data?.projects || listResp?.projects || listResp?.result || [];

    // Optionally list existing tasks to dedupe by custom field; if unavailable, we create directly.
    // For simplicity, we'll attempt a lookup per task using `tasks/list` filtered by custom field if supported.

    const results: { taskId: string; title: string; status: string }[] = [];

    for (const it of items) {
      const project = projects.find((p) =>
        (p.custom_fields || []).some(
          (cf) => cf.name === CUSTOM_FIELD_SPACE && cf.value === it.spaceId
        )
      );
      const title = `${it.taskName} [${it.listName}]`;

      if (!project) {
        results.push({
          taskId: it.taskId,
          title,
          status: "skipped_no_project",
        });
        continue;
      }

      // Try to find existing task by ClickUp Task ID custom field
      type Task = {
        id: string;
        title: string;
        custom_fields?: Array<{ name: string; value: string }>;
      };
      type TasksListResp =
        | { data?: { tasks?: Task[] } }
        | { tasks?: Task[] }
        | any;
      let existingTask: Task | undefined;
      try {
        const tasksList =
          (await scoro.post<TasksListResp>("tasks/list", {
            project_id: project.id,
          })) || {};
        const candidates: Task[] =
          tasksList?.data?.tasks || tasksList?.tasks || tasksList?.result || [];
        existingTask = candidates.find((t) =>
          (t.custom_fields || []).some(
            (cf) => cf.name === CUSTOM_FIELD_TASK && cf.value === it.taskId
          )
        );
      } catch (_) {
        // ignore list errors, proceed to create
      }

      if (existingTask) {
        results.push({ taskId: it.taskId, title, status: "exists" });
        continue;
      }

      // Create task
      type TaskModifyResp = { data?: { task?: Task } } | { task?: Task } | any;
      const createReq = {
        project_id: project.id,
        title,
        custom_fields: [
          { name: CUSTOM_FIELD_TASK, value: it.taskId },
          { name: CUSTOM_FIELD_SPACE, value: it.spaceId },
        ],
      };
      try {
        await scoro.post<TaskModifyResp>("tasks/modify", createReq);
        results.push({ taskId: it.taskId, title, status: "created" });
      } catch (e) {
        results.push({ taskId: it.taskId, title, status: "create_failed" });
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        results,
        customFields: { CUSTOM_FIELD_TASK, CUSTOM_FIELD_SPACE },
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
}
