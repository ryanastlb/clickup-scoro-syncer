import { NextRequest } from "next/server";

type ClickUpTask = {
  id: string;
  name: string;
  parent?: string | null;
  status?: { status: string } | null;
  time_spent?: number; // milliseconds
};

async function fetchFromClickUp<T>(
  endpoint: string,
  token: string
): Promise<T> {
  const response = await fetch(`https://api.clickup.com/api/v2${endpoint}`, {
    method: "GET",
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `ClickUp API error ${response.status}: ${response.statusText}${
        body ? ` - ${body}` : ""
      }`
    );
  }

  return (await response.json()) as T;
}

export async function GET(req: NextRequest) {
  const token = process.env.CLICKUP_API_TOKEN;
  if (!token) {
    return new Response(
      JSON.stringify({
        error:
          "Missing CLICKUP_API_TOKEN. Add it to your .env.local and restart the dev server.",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const { searchParams } = new URL(req.url);
  const listId = searchParams.get("listId");
  if (!listId) {
    return new Response(
      JSON.stringify({ error: "Missing required query parameter: listId" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    // ClickUp API: GET /list/{list_id}/task?subtasks=true
    const res = await fetchFromClickUp<{ tasks: ClickUpTask[] }>(
      `/list/${listId}/task?subtasks=true`,
      token
    );
    const tasks = res.tasks || [];
    return new Response(JSON.stringify({ tasks }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
