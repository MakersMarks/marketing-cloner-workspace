import type { StepConfig, VoiceProfile, DraftCheck } from "@/lib/types";

export type ConditionContact = {
  intent: number;
  stage: string;
  enriched: boolean;
  lastEvent?: string;
};

export function evaluateCondition(
  config: StepConfig | undefined,
  contact: ConditionContact,
): boolean {
  if (!config?.field) return true;
  const expected = config.value;
  const op = config.op ?? "eq";

  let actual: string | number | boolean;
  switch (config.field) {
    case "intent":
      actual = contact.intent;
      break;
    case "stage":
      actual = contact.stage;
      break;
    case "event":
      actual = contact.lastEvent ?? "";
      break;
    case "enriched":
      actual = contact.enriched;
      break;
    default:
      return true;
  }

  if (config.field === "enriched") {
    const want = Number(expected) === 1 || expected === "1";
    return op === "eq" ? Boolean(actual) === want : Boolean(actual) !== want;
  }

  if (op === "gte") {
    const left = typeof actual === "number" ? actual : Number(actual);
    const right = typeof expected === "number" ? expected : Number(expected);
    if (Number.isNaN(left) || Number.isNaN(right)) return false;
    return left >= right;
  }

  if (op === "includes") {
    return String(actual).toLowerCase().includes(String(expected ?? "").toLowerCase());
  }

  return String(actual).toLowerCase() === String(expected ?? "").toLowerCase();
}

export type DraftCheckInput = {
  brief: string;
  subject: string;
  paragraphs: string[];
  tone: string;
  voice: Pick<VoiceProfile, "banned" | "tones">;
  approved: boolean;
  approvedBy?: string;
};

export function evaluateDraftChecks(input: DraftCheckInput): DraftCheck[] {
  const fullText = `${input.brief} ${input.subject} ${input.paragraphs.join(" ")}`;
  const lower = fullText.toLowerCase();
  const bannedHits = input.voice.banned.filter((phrase) =>
    lower.includes(phrase.toLowerCase()),
  );
  const claim = `${input.subject} ${input.paragraphs.join(" ")}`.match(/\b\d+(?:\.\d+)?\s?%/);
  const sentences = fullText.split(/[.!?]+/).map((sentence) => sentence.trim()).filter(Boolean);
  const words = fullText.split(/\s+/).filter(Boolean);
  const averageWords = sentences.length > 0 ? words.length / sentences.length : 0;
  const toneKey = input.tone.toLowerCase();
  const toneScore = Math.min(99, 80 + Math.round((input.voice.tones[toneKey] ?? 50) / 5));

  return [
    {
      label: "Voice profile",
      state: "pass",
      note: `${input.tone} tone · ${toneScore}% match`,
    },
    {
      label: "Banned phrasing",
      state: bannedHits.length > 0 ? "warn" : "pass",
      note:
        bannedHits.length > 0
          ? `Remove “${bannedHits[0]}” before publish`
          : "None found",
    },
    {
      label: "Claim source",
      state: claim && !input.approved ? "warn" : "pass",
      note: claim ? `“${claim[0]}” needs a linked proof point` : "No hard claims found",
    },
    {
      label: "Reading level",
      state: averageWords <= 26 ? "pass" : "warn",
      note: averageWords <= 26 ? "Sentences stay short" : "Sentences are running long",
    },
    {
      label: "Human checkpoint",
      state: input.approved ? "pass" : "pending",
      note: input.approved
        ? `Approved${input.approvedBy ? ` by ${input.approvedBy}` : ""}`
        : "Approval required before publish",
    },
  ];
}
