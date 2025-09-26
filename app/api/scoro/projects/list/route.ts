import { NextRequest } from "next/server";
import { createScoroClient } from "@/lib/scoroClient";

type Project = {
  id: string;
  name: string;
  custom_fields?: Array<{ name: string; value: string }>;
};

type ListResp =
  | { data?: { projects?: Project[] } }
  | { projects?: Project[] }
  | { result?: Project[] }
  | any;

export async function GET(_req: NextRequest) {
  try {
    const scoro = createScoroClient();
    const limit = 100;
    let page = 1;
    const all: Project[] = [];
    for (;;) {
      const resp =
        (await scoro.post<ListResp>("projects/list", { limit, page })) || {};
      console.log(`[Scoro] projects/list page ${page} (limit ${limit})`);
      const items: Project[] =
        (resp?.data as any)?.projects ||
        (resp as any)?.projects ||
        (resp as any)?.result ||
        (Array.isArray(resp?.data) ? (resp?.data as any) : []);
      all.push(...(items || []));
      if (!Array.isArray(items) || items.length < limit) break;
      page += 1;
      if (page > 1000) break;
    }
    return new Response(JSON.stringify({ ok: true, projects: all }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
}
