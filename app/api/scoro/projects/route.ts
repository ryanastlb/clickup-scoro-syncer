import { NextRequest } from "next/server";
import { createScoroClient } from "@/lib/scoroClient";

type SpaceInput = { id: string; name: string };

export async function POST(req: NextRequest) {
  // Upsert Scoro projects for ClickUp spaces.
  // Expected body: { spaces: Array<{ id: string; name: string }> }
  try {
    // Initialize Scoro client (throws if env missing)
    const scoro = createScoroClient();

    const body = (await req.json()) as { spaces?: SpaceInput[] };
    const spaces = body.spaces || [];

    const CUSTOM_FIELD_SPACE =
      process.env.SCORO_CF_CLICKUP_SPACE_ID || "ClickUp_Space_ID";

    // Cache existing projects once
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
    const existing: Project[] =
      listResp?.data?.projects || listResp?.projects || listResp?.result || [];

    const results: {
      spaceId: string;
      spaceName: string;
      status: string;
      projectId?: string;
    }[] = [];

    for (const s of spaces) {
      const byCustom = existing.find((p) =>
        (p.custom_fields || []).some(
          (cf) => cf.name === CUSTOM_FIELD_SPACE && cf.value === s.id
        )
      );
      const byName = existing.find((p) => p.name === s.name);
      let project: Project | null = byCustom || byName || null;
      let status = project
        ? byCustom
          ? "exists_by_custom_field"
          : "exists_by_name"
        : "created";

      if (!project) {
        // Create project with custom field for ClickUp space id
        type ModifyResp =
          | { data?: { project?: Project } }
          | { project?: Project }
          | any;
        const createReq = {
          name: s.name,
          custom_fields: [{ name: CUSTOM_FIELD_SPACE, value: s.id }],
        };
        try {
          const created =
            (await scoro.post<ModifyResp>("projects/modify", createReq)) || {};
          const proj: Project =
            created?.data?.project ||
            created?.project ||
            created?.result ||
            null;
          if (proj) {
            project = proj;
          } else {
            status = "create_failed";
          }
        } catch (e) {
          status = "create_failed";
        }
      }

      results.push({
        spaceId: s.id,
        spaceName: s.name,
        status,
        projectId: project?.id,
      });
    }

    return new Response(
      JSON.stringify({ ok: true, results, customField: CUSTOM_FIELD_SPACE }),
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
