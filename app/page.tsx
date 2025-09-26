"use client";
import { useCallback, useMemo, useState } from "react";

function formatMs(ms?: number) {
  if (!ms || ms <= 0) return "0m";
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

type ApiResult = {
  logs: string[];
  teams: { id: string; name: string }[];
  spacesByTeam: Record<
    string,
    { id: string; name: string; archived?: boolean }[]
  >;
};

export default function Home() {
  const [isSyncing, setIsSyncing] = useState(false);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enabledSpaces] = useState<string[]>(["RYAN", "TEST-scoro-clickup"]);
  const [spacesFlat, setSpacesFlat] = useState<
    { teamId: string; teamName: string; id: string; name: string }[] | null
  >(null);
  const [enabledSpaceMatches, setEnabledSpaceMatches] = useState<
    { id: string; name: string }[] | null
  >(null);
  const [listsBySpace, setListsBySpace] = useState<
    Record<string, { id: string; name: string }[]>
  >({});
  const [tasksByList, setTasksByList] = useState<
    Record<
      string,
      {
        id: string;
        name: string;
        parent?: string | null;
        time_spent?: number;
      }[]
    >
  >({});
  const [scoroProjectsList, setScoroProjectsList] = useState<
    { id: string; name: string }[] | null
  >(null);
  const [scoroProjectsUpsert, setScoroProjectsUpsert] = useState<
    { spaceId: string; spaceName: string; status: string }[] | null
  >(null);
  const [scoroTasksResult, setScoroTasksResult] = useState<
    { taskId: string; title: string; status: string }[] | null
  >(null);
  const [scoroProjectsError, setScoroProjectsError] = useState<string | null>(
    null
  );
  const [scoroTasksError, setScoroTasksError] = useState<string | null>(null);

  type StepStatus = "idle" | "running" | "done" | "error";
  const [stepStatuses, setStepStatuses] = useState<{
    s1: StepStatus;
    s2: StepStatus;
    s3: StepStatus;
    s4: StepStatus;
    s5: StepStatus;
    s6: StepStatus;
  }>({
    s1: "idle",
    s2: "idle",
    s3: "idle",
    s4: "idle",
    s5: "idle",
    s6: "idle",
  });

  const setStep = (key: keyof typeof stepStatuses, status: StepStatus) =>
    setStepStatuses((prev) => ({ ...prev, [key]: status }));

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const ensureMinDuration = async (start: number, minMs = 4000) => {
    const elapsed = Date.now() - start;
    if (elapsed < minMs) await sleep(minMs - elapsed);
  };

  const onSync = useCallback(async () => {
    setIsSyncing(true);
    setResult(null);
    setError(null);
    setSpacesFlat(null);
    setEnabledSpaceMatches(null);
    setListsBySpace({});
    setTasksByList({});
    setScoroProjectsError(null);
    setScoroTasksError(null);
    setScoroProjectsList(null);
    setScoroProjectsUpsert(null);
    setStepStatuses({
      s1: "running",
      s2: "idle",
      s3: "idle",
      s4: "idle",
      s5: "idle",
      s6: "idle",
    });

    try {
      const s1Start = Date.now();
      const res = await fetch("/api/clickup/spaces", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Request failed");
        setStep("s1", "error");
        return;
      }
      setResult(data as ApiResult);

      // Step 1: flatten spaces
      const flattened: {
        teamId: string;
        teamName: string;
        id: string;
        name: string;
      }[] = [];
      for (const team of (data.teams || []) as { id: string; name: string }[]) {
        const spaces = (data.spacesByTeam?.[team.id] || []) as {
          id: string;
          name: string;
        }[];
        for (const s of spaces) {
          flattened.push({
            teamId: team.id,
            teamName: team.name,
            id: s.id,
            name: s.name,
          });
        }
      }
      console.log(`Step 1: Got ${flattened.length} spaces`);
      setSpacesFlat(flattened);
      await ensureMinDuration(s1Start);
      setStep("s1", "done");
      setStep("s2", "running");

      // Step 2: match enabled spaces
      const s2Start = Date.now();
      console.log("Step 2: Matching enabled spaces…");
      const matches = flattened.filter((s) => enabledSpaces.includes(s.name));
      setEnabledSpaceMatches(matches.map((m) => ({ id: m.id, name: m.name })));
      console.log(`Step 2: Enabled matches = ${matches.length}`);
      await ensureMinDuration(s2Start);
      setStep("s2", "done");
      setStep("s3", "running");

      // Step 3: get lists for each enabled space
      const s3Start = Date.now();
      console.log("Step 3: Fetching lists by space…");
      const listsAccumulator: Record<string, { id: string; name: string }[]> =
        {};
      for (const sp of matches) {
        const listsRes = await fetch(`/api/clickup/lists?spaceId=${sp.id}`, {
          cache: "no-store",
        });
        const listsData = await listsRes.json();
        listsAccumulator[sp.id] = (listsData?.lists || []) as {
          id: string;
          name: string;
        }[];
      }
      setListsBySpace(listsAccumulator);
      console.log(
        "Step 3: Lists fetched",
        Object.fromEntries(
          Object.entries(listsAccumulator).map(([k, v]) => [k, v.length])
        )
      );
      await ensureMinDuration(s3Start);
      setStep("s3", "done");
      setStep("s4", "running");

      // Step 4: get tasks & subtasks for each list
      const s4Start = Date.now();
      console.log("Step 4: Fetching tasks & subtasks…");
      const tasksAccumulator: Record<
        string,
        {
          id: string;
          name: string;
          parent?: string | null;
          time_spent?: number;
        }[]
      > = {};
      for (const spaceId of Object.keys(listsAccumulator)) {
        const listsForSpace = listsAccumulator[spaceId] || [];
        for (const list of listsForSpace) {
          const tasksRes = await fetch(`/api/clickup/tasks?listId=${list.id}`, {
            cache: "no-store",
          });
          const tasksData = await tasksRes.json();
          tasksAccumulator[list.id] = (tasksData?.tasks || []) as {
            id: string;
            name: string;
            parent?: string | null;
            time_spent?: number;
          }[];
        }
      }
      setTasksByList(tasksAccumulator);
      const totalTasks = Object.values(tasksAccumulator).reduce(
        (a, b) => a + b.length,
        0
      );
      console.log(`Step 4: Total tasks/subtasks fetched = ${totalTasks}`);
      await ensureMinDuration(s4Start);
      setStep("s4", "done");
      setStep("s6", "running");
      console.log("Step 5: Upserting Scoro projects (create missing)…");

      // Step 6: Upsert Scoro projects for enabled spaces
      let s6Start = 0;
      try {
        s6Start = Date.now();
        const projRes = await fetch("/api/scoro/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            spaces: (enabledSpaceMatches || []).map((s) => ({
              id: s.id,
              name: s.name,
            })),
          }),
        });
        if (!projRes.ok) {
          const txt = await projRes.text().catch(() => "");
          setScoroProjectsError(txt || `HTTP ${projRes.status}`);
          setScoroProjectsUpsert([]);
          setStep("s6", "error");
          console.error("Step 6 projects upsert error:", txt || projRes.status);
        } else {
          const projData = await projRes.json();
          setScoroProjectsUpsert(projData?.results || []);
          console.log(
            `Step 6: Projects upsert results = ${
              (projData?.results || []).length
            }`
          );
          await ensureMinDuration(s6Start);
          setStep("s6", "done");
        }
      } catch (_) {
        setScoroProjectsUpsert([]);
        setScoroProjectsError(
          "Network or unexpected error while upserting Scoro projects."
        );
        setStep("s6", "error");
        console.error("Step 6 exception while upserting Scoro projects");
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown error";
      setError(message);
    } finally {
      setIsSyncing(false);
    }
  }, [enabledSpaces]);

  const hasEnvError = useMemo(() => {
    return (error || "").toLowerCase().includes("clickup_api_token");
  }, [error]);

  return (
    <div className="font-sans min-h-screen p-8 sm:p-20">
      <main className="max-w-3xl mx-auto flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Scoro ↔ ClickUp Syncer</h1>
        <p className="text-sm opacity-80">Follow the steps below.</p>

        <div className="flex items-center gap-3">
          <button
            onClick={onSync}
            disabled={isSyncing}
            className="rounded-md bg-black text-white dark:bg-white dark:text-black px-4 py-2 text-sm disabled:opacity-50"
          >
            {isSyncing ? "Syncing..." : "Sync from ClickUp"}
          </button>
          {isSyncing && <span className="text-sm">Please wait…</span>}
        </div>

        {error && (
          <div className="rounded-md border border-red-300 bg-red-50 text-red-900 p-3 text-sm">
            {error}
            {hasEnvError && (
              <div className="mt-2 opacity-80">
                Set <code>CLICKUP_API_TOKEN</code> in <code>.env.local</code>{" "}
                and restart.
              </div>
            )}
          </div>
        )}

        {/* Step 1: Getting spaces */}
        {stepStatuses.s1 !== "idle" && (
          <section>
            <h2 className="font-medium mb-2 flex items-center gap-2">
              <img src="/clickup.svg" alt="ClickUp" className="w-5 h-5" />
              Step 1: Getting spaces
              {stepStatuses.s1 === "done" && (
                <span className="opacity-70">
                  ({(spacesFlat || []).length})
                </span>
              )}
            </h2>
            <div className="border rounded-md p-3 h-[200px] overflow-auto text-sm bg-white/50 dark:bg-black/20">
              {!result ? (
                <div className="opacity-60">Click Sync to fetch spaces.</div>
              ) : result.teams.length === 0 ? (
                <div>No teams found.</div>
              ) : !spacesFlat ? (
                <div>Preparing spaces…</div>
              ) : spacesFlat.length === 0 ? (
                <div>No spaces found.</div>
              ) : (
                <ul className="list-disc pl-5 space-y-1">
                  {spacesFlat.map((s) => (
                    <li key={s.id}>
                      {s.name} <span className="opacity-50">({s.id})</span>
                      <span className="opacity-60"> — {s.teamName}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="text-sm mt-2 flex items-center gap-2">
              {stepStatuses.s1 === "running" ? (
                <div className="flex items-center gap-1">
                  <div className="animate-pulse">●</div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.2s" }}
                  >
                    ●
                  </div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.4s" }}
                  >
                    ●
                  </div>
                </div>
              ) : stepStatuses.s1 === "done" ? (
                <div className="text-green-600 text-lg">✓</div>
              ) : stepStatuses.s1 === "error" ? (
                <div className="text-red-600">✗ Error</div>
              ) : null}
            </div>
          </section>
        )}

        {/* Step 2: Current enabled spaces */}
        {stepStatuses.s2 !== "idle" && (
          <section>
            <h2 className="font-medium mb-2 flex items-center gap-2">
              <img src="/clickup.svg" alt="ClickUp" className="w-5 h-5" />
              Step 2: Current enabled spaces
            </h2>
            <p className="mb-2">
              RYAN NOTE: we can control this list and only include clickup
              spaces that we want to
            </p>
            <div className="border rounded-md p-3 h-[200px] overflow-auto text-sm bg-white/50 dark:bg-black/20">
              {enabledSpaces.length === 0 ? (
                <div className="opacity-60">No enabled spaces configured.</div>
              ) : !spacesFlat ? (
                <div className="opacity-60">Run Step 1 first.</div>
              ) : !enabledSpaceMatches ? (
                <div>Matching enabled spaces…</div>
              ) : enabledSpaceMatches.length === 0 ? (
                <div>No enabled spaces found in your ClickUp.</div>
              ) : (
                <ul className="list-disc pl-5 space-y-1">
                  {enabledSpaceMatches.map((s) => (
                    <li key={s.id}>
                      {s.name} <span className="opacity-50">({s.id})</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="text-sm mt-2 flex items-center gap-2">
              {stepStatuses.s2 === "running" ? (
                <div className="flex items-center gap-1">
                  <div className="animate-pulse">●</div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.2s" }}
                  >
                    ●
                  </div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.4s" }}
                  >
                    ●
                  </div>
                </div>
              ) : stepStatuses.s2 === "done" ? (
                <div className="text-green-600 text-lg">✓</div>
              ) : stepStatuses.s2 === "error" ? (
                <div className="text-red-600">✗ Error</div>
              ) : null}
            </div>
          </section>
        )}

        {/* Step 3: Get the lists */}
        {stepStatuses.s3 !== "idle" && (
          <section>
            <h2 className="font-medium mb-2 flex items-center gap-2">
              <img src="/clickup.svg" alt="ClickUp" className="w-5 h-5" />
              Step 3: Get lists for selected space
            </h2>
            <div className="border rounded-md p-3 h-[200px] overflow-auto text-sm bg-white/50 dark:bg-black/20">
              {enabledSpaces.length === 0 ? (
                <div className="opacity-60">No enabled spaces configured.</div>
              ) : !enabledSpaceMatches ? (
                <div>Waiting for Step 2…</div>
              ) : Object.keys(listsBySpace).length === 0 ? (
                <div>Fetching lists…</div>
              ) : (
                <ul className="list-disc pl-5 space-y-1">
                  {enabledSpaceMatches.map((sp) => (
                    <li key={sp.id}>
                      <div className="font-medium">{sp.name}</div>
                      <ul className="list-disc pl-5">
                        {(listsBySpace[sp.id] || []).map((l) => (
                          <li key={l.id}>
                            {l.name}{" "}
                            <span className="opacity-50">({l.id})</span>
                          </li>
                        ))}
                        {(listsBySpace[sp.id] || []).length === 0 && (
                          <li className="opacity-60">No lists</li>
                        )}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="text-sm mt-2 flex items-center gap-2">
              {stepStatuses.s3 === "running" ? (
                <div className="flex items-center gap-1">
                  <div className="animate-pulse">●</div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.2s" }}
                  >
                    ●
                  </div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.4s" }}
                  >
                    ●
                  </div>
                </div>
              ) : stepStatuses.s3 === "done" ? (
                <div className="text-green-600 text-lg">✓</div>
              ) : stepStatuses.s3 === "error" ? (
                <div className="text-red-600">✗ Error</div>
              ) : null}
            </div>
          </section>
        )}

        {/* Step 4: Get all tasks and subtasks for selected list */}
        {stepStatuses.s4 !== "idle" && (
          <section>
            <h2 className="font-medium mb-2 flex items-center gap-2">
              <img src="/clickup.svg" alt="ClickUp" className="w-5 h-5" />
              Step 4: Get tasks and subtasks for list
            </h2>
            <div className="border rounded-md p-3 h-[200px] overflow-auto text-sm bg-white/50 dark:bg-black/20">
              {Object.keys(listsBySpace).length === 0 ? (
                <div className="opacity-60">Waiting for Step 3…</div>
              ) : Object.keys(tasksByList).length === 0 ? (
                <div>Fetching tasks…</div>
              ) : (
                <ul className="list-disc pl-5 space-y-1">
                  {(enabledSpaceMatches || []).map((sp) => (
                    <li key={sp.id}>
                      <div className="font-semibold">
                        Space: {sp.name}{" "}
                        <span className="opacity-50">({sp.id})</span>
                      </div>
                      <ul className="list-disc pl-5">
                        {(listsBySpace[sp.id] || []).map((l) => (
                          <li key={l.id}>
                            <div className="font-medium">
                              {l.name}{" "}
                              <span className="opacity-50">({l.id})</span>
                            </div>
                            <ul className="list-disc pl-5">
                              {(tasksByList[l.id] || []).map((t) => (
                                <li key={t.id}>
                                  {t.name}
                                  {typeof t.time_spent === "number" ? (
                                    <span className="opacity-70">
                                      {" "}
                                      — {formatMs(t.time_spent)}
                                    </span>
                                  ) : null}
                                  {t.parent ? (
                                    <span className="opacity-50">
                                      {" "}
                                      (subtask of {t.parent})
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                              {(tasksByList[l.id] || []).length === 0 && (
                                <li className="opacity-60">No tasks</li>
                              )}
                            </ul>
                          </li>
                        ))}
                        {(listsBySpace[sp.id] || []).length === 0 && (
                          <li className="opacity-60">No lists</li>
                        )}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="text-sm mt-2 flex items-center gap-2">
              {stepStatuses.s4 === "running" ? (
                <div className="flex items-center gap-1">
                  <div className="animate-pulse">●</div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.2s" }}
                  >
                    ●
                  </div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.4s" }}
                  >
                    ●
                  </div>
                </div>
              ) : stepStatuses.s4 === "done" ? (
                <div className="text-green-600 text-lg">✓</div>
              ) : stepStatuses.s4 === "error" ? (
                <div className="text-red-600">✗ Error</div>
              ) : null}
            </div>
          </section>
        )}

        {/* Step 5 removed (Scoro projects listing) */}

        {/* Step 5: Upsert Scoro projects (create missing only) */}
        {stepStatuses.s6 !== "idle" && (
          <section>
            <h2 className="font-medium mb-2 flex items-center gap-2">
              <img src="/scoro.svg" alt="Scoro" className="w-5 h-5" />
              Step 5: Upsert Scoro projects (create missing only)
            </h2>
            <div className="border rounded-md p-3 h-[200px] overflow-auto text-sm bg-white/50 dark:bg-black/20">
              {scoroProjectsError ? (
                <pre className="text-xs whitespace-pre-wrap">
                  {scoroProjectsError}
                </pre>
              ) : !scoroProjectsUpsert ? (
                <div>Upserting projects…</div>
              ) : (
                <ul className="list-disc pl-5 space-y-1">
                  {(scoroProjectsUpsert || []).map((r) => (
                    <li key={`proj-${r.spaceId}`}>
                      Project for {r.spaceName}{" "}
                      <span className="opacity-50">({r.spaceId})</span> —{" "}
                      {r.status}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="text-sm mt-2 flex items-center gap-2">
              {stepStatuses.s6 === "running" ? (
                <div className="flex items-center gap-1">
                  <div className="animate-pulse">●</div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.2s" }}
                  >
                    ●
                  </div>
                  <div
                    className="animate-pulse"
                    style={{ animationDelay: "0.4s" }}
                  >
                    ●
                  </div>
                </div>
              ) : stepStatuses.s6 === "done" ? (
                <div className="text-green-600 text-lg">✓</div>
              ) : stepStatuses.s6 === "error" ? (
                <div className="text-red-600">✗ Error</div>
              ) : null}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
