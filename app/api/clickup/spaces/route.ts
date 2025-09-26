import { NextRequest } from "next/server";

type ClickUpTeam = {
  id: string;
  name: string;
};

type ClickUpSpace = {
  id: string;
  name: string;
  archived?: boolean;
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

export async function GET(_req: NextRequest) {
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

  const logs: string[] = [];

  try {
    logs.push("Fetching ClickUp teams...");
    const teamsResponse = await fetchFromClickUp<{ teams: ClickUpTeam[] }>(
      "/team",
      token
    );
    const teams = teamsResponse.teams || [];
    logs.push(`Found ${teams.length} team(s).`);

    const spacesByTeam: Record<string, ClickUpSpace[]> = {};

    for (const team of teams) {
      logs.push(`Fetching spaces for team: ${team.name} (${team.id})...`);

      // ClickUp API: GET /team/{team_id}/space
      const spacesResponse = await fetchFromClickUp<{ spaces: ClickUpSpace[] }>(
        `/team/${team.id}/space?archived=false`,
        token
      );

      const spaces = spacesResponse.spaces || [];
      spacesByTeam[team.id] = spaces;
      logs.push(`→ ${spaces.length} space(s) in team ${team.name}.`);
    }

    return new Response(
      JSON.stringify({
        logs,
        teams,
        spacesByTeam,
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    logs.push(`Error: ${message}`);
    return new Response(JSON.stringify({ error: message, logs }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
