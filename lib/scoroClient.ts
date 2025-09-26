type ScoroClientConfig = {
  baseUrl: string;
  apiKey: string;
  companyAccountId: string;
};

export function createScoroClient(): {
  config: ScoroClientConfig;
  post: <T>(path: string, request: Record<string, unknown>) => Promise<T>;
} {
  const rawBase = process.env.SCORO_COMPANY_BASE_URL;
  const apiKeyEnv = process.env.SCORO_API_KEY;
  if (!apiKeyEnv) {
    throw new Error(
      "Missing SCORO_API_KEY. Add it to your .env.local and restart the dev server."
    );
  }
  if (!rawBase) {
    throw new Error(
      "Missing SCORO_COMPANY_BASE_URL. Add it to your .env.local and restart the dev server."
    );
  }

  const base = String(rawBase).replace(/\/$/, "");
  const apiKey = String(apiKeyEnv);
  const companyAccountId =
    process.env.SCORO_COMPANY_ACCOUNT_ID ||
    new URL(base).hostname.split(".")[0];

  async function post<T>(
    path: string,
    request: Record<string, unknown>
  ): Promise<T> {
    // Assume base already includes /api/v2 as per environment configuration
    const url = `${base.replace(/\/$/, "")}/${path}`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apiKey,
      } as Record<string, string>,
      cache: "no-store",
      body: JSON.stringify({
        lang: "eng",
        company_account_id: companyAccountId,
        apiKey,
        request,
      }),
    });
    if (!response.ok) {
      const txt = await response.text().catch(() => "");
      throw new Error(
        `Scoro API ${path} error ${response.status}: ${response.statusText}${
          txt ? ` - ${txt}` : ""
        }`
      );
    }
    return (await response.json()) as T;
  }

  return {
    config: { baseUrl: base, apiKey, companyAccountId },
    post,
  };
}
