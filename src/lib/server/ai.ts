import { all, one } from "./db";
import type { DraftCheck, VoiceProfile } from "@/lib/types";
import { evaluateDraftChecks } from "./workflow";

export type Channel = "email" | "landing" | "social";
export type Tone = "Confident" | "Warm" | "Technical";

export const DRAFT_COST = 6;
export const REPURPOSE_COST = 6;
export const CHANNELS: Channel[] = ["email", "landing", "social"];
export const TONES: Tone[] = ["Confident", "Warm", "Technical"];

const SUBJECTS = [
  "Build a set. Keep 15% off.",
  "Three pieces, one better price",
  "Your bundle, your call",
];

const TONE_LINES: Record<Tone, string> = {
  Confident:
    "Pick three pieces, see the discount land before checkout, and change the mix until it fits. That is the whole offer.",
  Warm:
    "There is no wrong combination. Choose what you already reach for, and the maths takes care of itself.",
  Technical:
    "Pricing recalculates on every change, so the set discount applies before checkout with no code and no minimum beyond three pieces.",
};

export type GeneratedDraft = {
  subject: string;
  paragraphs: string[];
  cta: string;
  provider: string;
};

function relevantKnowledge(brief: string, knowledge: { title: string; content: string }[]) {
  const words = brief
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 4);
  return (
    knowledge.find((item) =>
      words.some((word) => `${item.title} ${item.content}`.toLowerCase().includes(word)),
    ) ?? knowledge[0]
  );
}

export function localDraft(
  brief: string,
  channel: Channel,
  tone: Tone,
  variant: number,
  knowledge: { title: string; content: string }[],
): GeneratedDraft {
  const cleaned = brief.trim().replace(/\s+/g, " ") || "Introduce the bundle builder.";
  const subject = SUBJECTS[variant % SUBJECTS.length];
  const fact = relevantKnowledge(brief, knowledge)?.content;

  if (channel === "social") {
    return {
      subject: "Three pieces. One calmer price.",
      paragraphs: [
        cleaned,
        fact
          ? `${fact} No code to remember, and no countdown attached.`
          : "The 15% lands at checkout, with no code to remember and no countdown to race.",
      ],
      cta: "See the builder",
      provider: "local",
    };
  }

  if (channel === "landing") {
    return {
      subject: "Three pieces. A calmer price.",
      paragraphs: [
        cleaned,
        TONE_LINES[tone],
        fact ?? "Free returns for 30 days, so the only risk is liking it more than you expected.",
      ],
      cta: "Start a bundle",
      provider: "local",
    };
  }

  return {
    subject,
    paragraphs: [
      cleaned,
      TONE_LINES[tone],
      fact ?? "No countdown and no dark patterns. The set price stays on the page while you decide.",
    ],
    cta: "Build your set",
    provider: "local",
  };
}

function parseProviderJson(raw: string, provider: string): GeneratedDraft | null {
  try {
    const cleaned = raw.replace(/```json/gi, "").replace(/```/g, "").trim();
    const parsed = JSON.parse(cleaned) as {
      subject?: unknown;
      paragraphs?: unknown;
      cta?: unknown;
    };
    if (typeof parsed.subject !== "string") return null;
    if (!Array.isArray(parsed.paragraphs)) return null;
    const paragraphs = parsed.paragraphs.filter(
      (paragraph): paragraph is string => typeof paragraph === "string" && paragraph.trim().length > 0,
    );
    if (paragraphs.length === 0) return null;
    return {
      subject: parsed.subject.slice(0, 200),
      paragraphs: paragraphs.slice(0, 6).map((paragraph) => paragraph.slice(0, 1400)),
      cta: typeof parsed.cta === "string" ? parsed.cta.slice(0, 80) : "See how it works",
      provider,
    };
  } catch {
    return null;
  }
}

export async function generateDraftContent(input: {
  accountId: string;
  workspaceName: string;
  brief: string;
  channel: Channel;
  tone: Tone;
  variant: number;
}): Promise<GeneratedDraft> {
  const voice = one<{ tones_json: string; banned_json: string; reading_level: string }>(
    "SELECT tones_json, banned_json, reading_level FROM voice_profiles WHERE account_id = ?",
    [input.accountId],
  );
  // Brand entries lead so the analysed positioning survives the prompt window.
  const knowledge = all<{ title: string; content: string }>(
    `SELECT title, content FROM knowledge WHERE account_id = ?
     ORDER BY CASE WHEN title LIKE 'Brand · %' THEN 0 ELSE 1 END, created_at DESC LIMIT 8`,
    [input.accountId],
  );

  let tones: Record<string, number> = {};
  let banned: string[] = [];
  try {
    tones = voice ? (JSON.parse(voice.tones_json) as Record<string, number>) : {};
    banned = voice ? (JSON.parse(voice.banned_json) as string[]) : [];
  } catch {
    tones = {};
    banned = [];
  }

  const groqKey = process.env.GROQ_API_KEY;
  const apiKey = groqKey ?? process.env.AI_API_KEY;
  if (!apiKey) {
    return localDraft(input.brief, input.channel, input.tone, input.variant, knowledge);
  }

  const baseUrl = (
    groqKey
      ? "https://api.groq.com/openai/v1"
      : (process.env.AI_BASE_URL || "https://api.openai.com/v1")
  ).replace(/\/$/, "");
  const model = process.env.AI_MODEL || (groqKey ? "openai/gpt-oss-120b" : "gpt-4o-mini");
  const providerName = groqKey ? `groq · ${model}` : model;
  const system = [
    `You write marketing copy for ${input.workspaceName}.`,
    "Follow the brand profile exactly. Never use blocked phrases. Never invent a statistic or a proof point.",
    "Return JSON only, with keys: subject (string), paragraphs (array of 2-4 strings), cta (string).",
    `Tone targets: ${Object.entries(tones)
      .map(([name, value]) => `${name} ${value}/100`)
      .join(", ")}.`,
    `Blocked phrases: ${banned.length > 0 ? banned.join(", ") : "none"}.`,
    voice?.reading_level ? `Reading level: ${voice.reading_level}.` : "",
    knowledge.length > 0
      ? `Approved knowledge:\n${knowledge
          .map((item) => `- ${item.title}: ${item.content}`)
          .join("\n")}`
      : "",
    "Keep sentences short. Lead with the customer situation. One claim per paragraph.",
  ]
    .filter(Boolean)
    .join("\n");

  const user = [
    `Brief: ${input.brief}`,
    `Channel: ${input.channel}`,
    `Tone: ${input.tone}`,
    `Variant: ${input.variant + 1}`,
    "Write the final copy, not an explanation.",
  ].join("\n");

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      let reason = `http_${response.status}`;
      try {
        const body = (await response.json()) as {
          error?: { code?: string; type?: string };
        };
        reason = body.error?.code ?? body.error?.type ?? reason;
      } catch {
        // Keep the HTTP status when the error body is not JSON.
      }
      console.warn(`AI provider rejected the request: ${response.status} ${reason}`);
      return {
        ...localDraft(input.brief, input.channel, input.tone, input.variant, knowledge),
        provider: `local-fallback · ${reason}`,
      };
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = payload.choices?.[0]?.message?.content;
    const parsed = content ? parseProviderJson(content, providerName) : null;
    if (!parsed) {
      console.warn("AI provider returned content that was not valid draft JSON");
      return {
        ...localDraft(input.brief, input.channel, input.tone, input.variant, knowledge),
        provider: "local-fallback · invalid_json",
      };
    }
    return parsed;
  } catch (error) {
    console.warn(
      "AI provider request failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    const fallback = localDraft(input.brief, input.channel, input.tone, input.variant, knowledge);
    return { ...fallback, provider: "local-fallback · network" };
  }
}

export function checksFor(
  brief: string,
  subject: string,
  paragraphs: string[],
  tone: string,
  voice: VoiceProfile,
  approved: boolean,
  approvedBy?: string,
): DraftCheck[] {
  return evaluateDraftChecks({
    brief,
    subject,
    paragraphs,
    tone,
    voice,
    approved,
    approvedBy,
  });
}

export function isChannel(value: string): value is Channel {
  return (CHANNELS as string[]).includes(value);
}

export function isTone(value: string): value is Tone {
  return (TONES as string[]).includes(value);
}
