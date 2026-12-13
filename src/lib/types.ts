export type Workspace = {
  id: string;
  name: string;
  kind: string;
  initials: string;
  accent: string;
  apiKey?: string;
  cap?: number;
};

export type ContactStage = "New" | "Qualified" | "In journey" | "At risk" | "Customer";

export type TimelineEntry = { label: string; when: string };

export type Contact = {
  id: string;
  workspaceId: string;
  name: string;
  email: string;
  company: string;
  role: string;
  signal: string;
  intent: number;
  stage: ContactStage;
  enriched: boolean;
  owner: string;
  value: string;
  customerValue: number;
  firstSeen: string;
  fit: number;
  region: string;
  tags: string[];
  timeline: TimelineEntry[];
};

export type FlowNodeType =
  | "trigger"
  | "wait"
  | "rule"
  | "branch"
  | "send"
  | "agent"
  | "review"
  | "goal";

export type StepConfig = {
  event?: string;
  hours?: number;
  channel?: "email" | "sms";
  subject?: string;
  body?: string;
  field?: "intent" | "stage" | "enriched" | "event";
  op?: "gte" | "eq" | "includes";
  value?: string | number;
  action?: "enrich" | "draft" | "summarise";
};

export type FlowNode = {
  id: string;
  type: FlowNodeType;
  title: string;
  detail: string;
  meta?: string;
  config?: StepConfig;
  paths?: { label: string; nodes: FlowNode[] }[];
};

export type JourneyStatus = "live" | "paused" | "draft";

export type Journey = {
  id: string;
  workspaceId: string;
  name: string;
  status: JourneyStatus;
  goal: string;
  trigger: string;
  enrolled: number;
  completion: number;
  influenced: string;
  steps: FlowNode[];
};

export type AgentTaskStatus = "ready" | "queued" | "done";

export type AgentTask = {
  id: string;
  workspaceId: string | "all";
  title: string;
  detail: string;
  credits: number;
  review: boolean;
  agent: string;
  status: AgentTaskStatus;
};

export type ReviewStatus = "pending" | "approved" | "changes";

export type ReviewItem = {
  id: string;
  workspaceId: string;
  title: string;
  meta: string;
  kind: "Draft" | "Batch" | "Agent note" | "Message";
  status: ReviewStatus;
  createdAt: string;
};

export type RuleCheck = {
  id: string;
  name: string;
  detail: string;
  enabled: boolean;
  last: string;
  tone: "ok" | "watch";
};

export type AuditEntry = {
  id: string;
  action: string;
  who: string;
  when: string;
  state: "approved" | "held" | "auto" | "paused" | "sent" | "updated";
};

export type DraftCheckState = "pass" | "warn" | "pending";

export type DraftCheck = {
  label: string;
  state: DraftCheckState;
  note: string;
};

export type DraftAssets = {
  subjects: string[];
  posts: string[];
  meta: string;
};

export type Draft = {
  id: string;
  workspaceId: string;
  channel: "email" | "landing" | "social";
  tone: string;
  brief: string;
  subject: string;
  paragraphs: string[];
  cta: string;
  status: "pending_review" | "approved" | "changes_requested";
  checks: DraftCheck[];
  provider: string;
  credits: number;
  createdAt: string;
  approvedBy?: string;
  assets?: DraftAssets;
};

export type VoiceProfile = {
  id: string;
  name: string;
  tones: Record<string, number>;
  banned: string[];
  readingLevel: string;
};

export type KnowledgeItem = { id: string; title: string; content: string };

export type MessageRecord = {
  id: string;
  contactName: string;
  channel: string;
  subject: string;
  status: string;
  provider: string;
  sentAt: string;
};

export type Analytics = {
  qualified: number;
  liveJourneys: number;
  totalJourneys: number;
  awaitingReview: number;
  creditsUsed: number;
  creditsCap: number;
  resetInDays: number;
  pipeline: { label: string; count: number }[];
  series: { intent: number[]; credits: number[]; reviews: number[] };
};

export type Guardrails = {
  threshold: number;
  pauseEnabled: boolean;
  caps: { workspaceId: string; used: number; cap: number; enabled: boolean }[];
};

export type DeliveryInfo = {
  aiProvider: string;
  emailProvider: string;
  emailConfigured: boolean;
  aiConfigured: boolean;
  webhookUrl: string;
};

export type Bootstrap = {
  user: { id: string; name: string; email: string };
  /** True when the app opens without a sign-in step (owner-only mode). */
  singleUser: boolean;
  /** True when the records were seeded as examples, not real customers. */
  sampleData: boolean;
  account: { id: string; name: string };
  workspaces: Workspace[];
  contacts: Contact[];
  journeys: Journey[];
  tasks: AgentTask[];
  reviews: ReviewItem[];
  audit: AuditEntry[];
  rules: RuleCheck[];
  analytics: Analytics;
  guardrails: Guardrails;
  studio: {
    profile: VoiceProfile;
    knowledge: KnowledgeItem[];
    drafts: Draft[];
  };
  messages: MessageRecord[];
  brand: BrandProfile | null;
  social: SocialInfo;
  autopilot: AutopilotInfo;
  delivery: DeliveryInfo;
};

export type BrandProfile = {
  website: string;
  name: string;
  oneLiner: string;
  audience: string;
  pillars: string[];
  keywords: string[];
  offers: string[];
  tones: Record<string, number>;
  readingLevel: string;
  pages: string[];
  provider: string;
  analyzedAt: string;
  /** Language every post is written in. Empty means English. */
  language: string;
  /** Colour read from the analysed site. Absent until a site with colour is read. */
  colors?: { primary: string };
};

export type SocialPlatform =
  | "x"
  | "facebook"
  | "tiktok"
  | "instagram"
  | "youtube"
  | "linkedin"
  | "pinterest"
  | "google_business";

/** One connection input a platform needs from the owner. */
export type ChannelField = {
  key: "handle" | "externalId" | "token" | "refreshToken" | "clientId" | "clientSecret";
  label: string;
  placeholder: string;
  secret?: boolean;
  optional?: boolean;
  hint?: string;
};

export type SocialAccount = {
  id: string;
  platform: SocialPlatform;
  handle: string;
  status: "connected" | "blocked";
  createdAt: string;
};

export type SocialPostStatus =
  | "draft"
  | "pending_review"
  | "scheduled"
  | "posted"
  | "blocked"
  | "failed";

export type SocialPost = {
  id: string;
  workspaceId: string;
  platform: SocialPlatform;
  body: string;
  status: SocialPostStatus;
  mediaUrl?: string;
  cardUrl?: string;
  /** Up to five PNG carousel cards, in order. */
  cardUrls?: string[];
  scheduledAt?: string;
  postedAt?: string;
  externalUrl?: string;
  error?: string;
  createdAt: string;
};

export type ResearchItem = {
  id: string;
  title: string;
  url: string;
  source: string;
  summary: string;
  angle: string;
  score: number;
  createdAt: string;
};

export type SocialChannel = {
  platform: SocialPlatform;
  label: string;
  /** Two-letter label for the calendar and slot chips. */
  short: string;
  limit: number;
  connected: boolean;
  handle?: string;
  /** Days until the stored token stops working, when the platform reports an expiry. */
  expiresIn?: number;
  note: string;
  /** True when the channel publishes a rendered vertical video. */
  video: boolean;
  /** Link to the platform's own publishing documentation. */
  docs: string;
  /** Steps the owner must take once, in order. */
  setup: string[];
  /** Inputs this card shows. */
  fields: ChannelField[];
};

export type AutopilotSettings = {
  enabled: boolean;
  postsPerWeek: number;
  requireApproval: boolean;
  /** Make one video for a fresh story on every run, with nobody watching. */
  autoVideo: boolean;
  workspaceId?: string;
  lastRunAt?: string;
  lastResult?: string;
};

export type ContentSlot = {
  id: string;
  platform: SocialPlatform;
  weekday: number;
  hour: number;
  enabled: boolean;
};

export type AutopilotInfo = {
  settings: AutopilotSettings;
  slots: ContentSlot[];
  /** Every scheduled or pending post on the account, so counts match what approve-all acts on. */
  queued: SocialPost[];
};

export type RadarHit = {
  id: string;
  term: string;
  source: string;
  title: string;
  url: string;
  author: string;
  summary: string;
  score: number;
  publishedAt?: string;
  createdAt: string;
};

export type RadarTerm = {
  id: string;
  term: string;
  kind: "brand" | "competitor" | "topic";
};

export type HookVariant = {
  id: string;
  researchId: string;
  hook: string;
  score: number;
};

export type SocialInfo = {
  channels: SocialChannel[];
  posts: SocialPost[];
  research: ResearchItem[];
  /** Live conversation hits from keyless public sources. */
  radar: { terms: RadarTerm[]; hits: RadarHit[] };
  /** Latest hook variants, newest story first. */
  hooks: HookVariant[];
  webhookUrl: string | null;
  videoEnabled: boolean;
  feeds: string[];
};

export type ApiResult = {
  ok: boolean;
  message?: string;
  error?: string;
  bootstrap?: Bootstrap;
};

export type HubTab =
  | "overview"
  | "signals"
  | "journeys"
  | "studio"
  | "social"
  | "inbox"
  | "results"
  | "library"
  | "engage"
  | "intel"
  | "traffic"
  | "guardrails";

export type SiteSummary = {
  workspaceId: string;
  domain: string;
  key: string;
  scriptUrl: string;
  snippet: string;
  bestTimes?: { label: string; pageviews: number; days: number }[];
  bestTimeNote?: string;
  days: number;
  receiving: boolean;
  lastEventAt: string | null;
  totals: {
    visitors: number;
    pageviews: number;
    sessions: number;
    returningVisitors: number;
    clicks: number;
    avgSeconds: number;
  };
  live: { visitors: number; pageviews: number; windowMinutes: number };
  daily: { date: string; visitors: number; pageviews: number }[];
  pages: { path: string; title: string; views: number; visitors: number; avgSeconds: number }[];
  sources: { source: string; visitors: number }[];
  places: { place: string; kind: "country" | "zone" | "unknown"; visitors: number }[];
  devices: { device: string; visitors: number }[];
  clicks: { label: string; count: number }[];
  recent: {
    path: string;
    title: string;
    source: string;
    place: string;
    device: string;
    kind: string;
    at: string;
  }[];
};

export type Mutate = (payload: Record<string, unknown>) => Promise<ApiResult | null>;
