export type AiConfig = {
  key: string;
  baseUrl: string;
  model: string;
  provider: string;
};

export type AiReply<T> =
  | { ok: true; data: T; provider: string }
  | { ok: false; reason: string; provider: string };

export function aiConfig(): AiConfig | null {
  const groqKey = process.env.GROQ_API_KEY;
  // A paid key is used only when someone opts in by name. A leftover AI_API_KEY
  // must never turn a free-tier outage into a bill.
  const paidKey = process.env.AI_PROVIDER === "openai" ? process.env.AI_API_KEY : undefined;
  const apiKey = groqKey ?? paidKey;
  if (!apiKey) return null;
  const baseUrl = (
    groqKey ? "https://api.groq.com/openai/v1" : process.env.AI_BASE_URL || "https://api.openai.com/v1"
  ).replace(/\/$/, "");
  const model = process.env.AI_MODEL || (groqKey ? "openai/gpt-oss-120b" : "gpt-4o-mini");
  return {
    key: apiKey,
    baseUrl,
    model,
    provider: groqKey ? `groq · ${model}` : model,
  };
}

function parseJson(raw: string): unknown {
  const cleaned = raw
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  try {
    return JSON.parse(cleaned) as unknown;
  } catch {
    return null;
  }
}

/**
 * One-shot JSON completion against the configured OpenAI-compatible provider.
 * Never throws: callers fall back to deterministic local content on failure.
 */
export async function chatJson<T>(
  system: string,
  user: string,
  options: { timeoutMs?: number; temperature?: number; maxTokens?: number } = {},
): Promise<AiReply<T>> {
  const config = aiConfig();
  if (!config) return { ok: false, reason: "no_key", provider: "local" };

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.model,
        temperature: options.temperature ?? 0.6,
        max_tokens: options.maxTokens ?? 1_200,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 25_000),
    });
    if (!response.ok) {
      let reason = `http_${response.status}`;
      try {
        const body = (await response.json()) as { error?: { code?: string; type?: string } };
        reason = body.error?.code ?? body.error?.type ?? reason;
      } catch {
        // Keep the HTTP status when the body is not JSON.
      }
      return { ok: false, reason, provider: config.provider };
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = payload.choices?.[0]?.message?.content;
    const parsed = content ? parseJson(content) : null;
    if (parsed === null) return { ok: false, reason: "invalid_json", provider: config.provider };
    return { ok: true, data: parsed as T, provider: config.provider };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "network",
      provider: config.provider,
    };
  }
}
