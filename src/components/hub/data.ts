export type AppKey = "meridian" | "slate" | "fieldnote";
export type AppFilter = AppKey | "all";
export type HubTab = "overview" | "signals" | "journeys" | "studio" | "guardrails";

export type AppInfo = {
  key: AppKey;
  name: string;
  kind: string;
  initials: string;
  accent: string;
};

export const APPS: AppInfo[] = [
  { key: "meridian", name: "Meridian Supply", kind: "Storefront", initials: "MS", accent: "#5eead4" },
  { key: "slate", name: "Slate Notes", kind: "Product app", initials: "SN", accent: "#bef264" },
  { key: "fieldnote", name: "Fieldnote", kind: "Editorial site", initials: "FN", accent: "#fcd34d" },
];

export function appInfo(key: AppKey): AppInfo {
  return APPS.find((app) => app.key === key) ?? APPS[0];
}

export type LeadStage = "New" | "Qualified" | "In journey" | "At risk" | "Customer";

export type Lead = {
  id: string;
  name: string;
  company: string;
  role: string;
  app: AppKey;
  signal: string;
  intent: number;
  stage: LeadStage;
  enriched: boolean;
  owner: string;
  value: string;
  firstSeen: string;
  fit: number;
  region: string;
  tags: string[];
  timeline: { label: string; when: string }[];
};

export const LEADS: Lead[] = [
  {
    id: "lead-nadia",
    name: "Nadia Okafor",
    company: "Ridgeline Outfitters",
    role: "Head of Growth",
    app: "meridian",
    signal: "Viewed bundle pricing three times, then left a three-piece cart",
    intent: 94,
    stage: "Qualified",
    enriched: true,
    owner: "Scout agent",
    value: "$4,800",
    firstSeen: "12m ago",
    fit: 91,
    region: "Portland, US",
    tags: ["high intent", "repeat visitor"],
    timeline: [
      { label: "Bundle cart created · 3 items", when: "12m ago" },
      { label: "Pricing page · 6m 40s session", when: "2h ago" },
      { label: "Newsletter click · spring layers", when: "Yesterday" },
    ],
  },
  {
    id: "lead-theo",
    name: "Theo Lindqvist",
    company: "Harbor & Pine",
    role: "Operations lead",
    app: "meridian",
    signal: "Abandoned a set at checkout, returned to the saved cart twice",
    intent: 88,
    stage: "In journey",
    enriched: true,
    owner: "Scout agent",
    value: "$2,340",
    firstSeen: "38m ago",
    fit: 84,
    region: "Malmö, SE",
    tags: ["cart recovery", "wholesale"],
    timeline: [
      { label: "Checkout abandoned · $214 set", when: "38m ago" },
      { label: "Recovery email opened", when: "2h ago" },
      { label: "Saved cart updated", when: "Yesterday" },
    ],
  },
  {
    id: "lead-priya",
    name: "Priya Raghavan",
    company: "Common Thread Co.",
    role: "Founder",
    app: "slate",
    signal: "Invited four teammates and opened the shared workspace guide",
    intent: 91,
    stage: "Qualified",
    enriched: false,
    owner: "Unassigned",
    value: "$6,120",
    firstSeen: "1h ago",
    fit: 93,
    region: "Bengaluru, IN",
    tags: ["expansion", "team lead"],
    timeline: [
      { label: "Invited 4 teammates", when: "1h ago" },
      { label: "Read the workspace guide · 4m", when: "3h ago" },
      { label: "Completed trial checklist", when: "Day 2" },
    ],
  },
  {
    id: "lead-jonah",
    name: "Jonah Kim",
    company: "Cedarline Health",
    role: "VP Marketing",
    app: "meridian",
    signal: "Requested a wholesale quote after comparing two collection pages",
    intent: 97,
    stage: "New",
    enriched: false,
    owner: "Unassigned",
    value: "$11,500",
    firstSeen: "6m ago",
    fit: 88,
    region: "Seattle, US",
    tags: ["quote request", "enterprise"],
    timeline: [
      { label: "Wholesale quote form submitted", when: "6m ago" },
      { label: "Collection comparison · 9m", when: "1h ago" },
      { label: "Arrived from paid search", when: "Today" },
    ],
  },
  {
    id: "lead-elena",
    name: "Elena Duarte",
    company: "Fieldnote reader",
    role: "Editor",
    app: "fieldnote",
    signal: "Read five essays this week and subscribed to the Friday dispatch",
    intent: 82,
    stage: "New",
    enriched: false,
    owner: "Unassigned",
    value: "$480",
    firstSeen: "2h ago",
    fit: 76,
    region: "Lisbon, PT",
    tags: ["editorial", "subscriber"],
    timeline: [
      { label: "Subscribed · Friday dispatch", when: "2h ago" },
      { label: "Read 5 essays · 26m total", when: "This week" },
      { label: "Shared one essay", when: "Tuesday" },
    ],
  },
  {
    id: "lead-marcus",
    name: "Marcus Bell",
    company: "Bellwether Legal",
    role: "Managing partner",
    app: "slate",
    signal: "Spent six minutes on the security page and downloaded the review packet",
    intent: 76,
    stage: "In journey",
    enriched: true,
    owner: "Signal agent",
    value: "$3,900",
    firstSeen: "4h ago",
    fit: 81,
    region: "Chicago, US",
    tags: ["security review", "mid-market"],
    timeline: [
      { label: "Downloaded security packet", when: "4h ago" },
      { label: "Security page · 6m 10s", when: "4h ago" },
      { label: "Trial extended once", when: "Day 9" },
    ],
  },
  {
    id: "lead-amara",
    name: "Amara Osei",
    company: "Bright Loom Studio",
    role: "Product lead",
    app: "slate",
    signal: "Team usage down 40% for ten days; two seats unused since Monday",
    intent: 34,
    stage: "At risk",
    enriched: true,
    owner: "Retention agent",
    value: "$2,760",
    firstSeen: "10d ago",
    fit: 67,
    region: "Accra, GH",
    tags: ["churn risk", "seat drop"],
    timeline: [
      { label: "Weekly active seats fell to 3", when: "2d ago" },
      { label: "Two seats idle for 10 days", when: "Today" },
      { label: "Support ticket closed", when: "6d ago" },
    ],
  },
  {
    id: "lead-sam",
    name: "Sam Whitaker",
    company: "North Loop Studio",
    role: "Creative director",
    app: "fieldnote",
    signal: "Downloaded the brand guide and reopened it three times",
    intent: 68,
    stage: "New",
    enriched: false,
    owner: "Unassigned",
    value: "$1,200",
    firstSeen: "Yesterday",
    fit: 73,
    region: "Minneapolis, US",
    tags: ["brand guide", "studio"],
    timeline: [
      { label: "Brand guide downloaded", when: "Yesterday" },
      { label: "Reopened guide 3×", when: "Yesterday" },
      { label: "Came from a partner link", when: "2d ago" },
    ],
  },
];

export type AgentTask = {
  id: string;
  title: string;
  detail: string;
  app: AppKey | "all";
  credits: number;
  review: boolean;
  agent: string;
};

export const AGENT_TASKS: AgentTask[] = [
  {
    id: "task-enrich",
    title: "Enrich 48 new signups",
    detail: "Fills firmographics, stack and fit scores for records created in the last 24 hours.",
    app: "slate",
    credits: 12,
    review: false,
    agent: "Enrichment agent",
  },
  {
    id: "task-winback",
    title: "Draft win-back sequence",
    detail: "Writes three emails for 22 lapsing buyers using the Meridian voice profile.",
    app: "meridian",
    credits: 18,
    review: true,
    agent: "Studio agent",
  },
  {
    id: "task-notes",
    title: "Summarize 9 call notes",
    detail: "Turns recent discovery calls into objections, next steps and follow-up tasks.",
    app: "fieldnote",
    credits: 6,
    review: false,
    agent: "Research agent",
  },
];

export const PIPELINE = [
  { label: "Captured", count: 1284 },
  { label: "Enriched", count: 946 },
  { label: "Qualified", count: 312 },
  { label: "In journey", count: 188 },
  { label: "Customer", count: 64 },
];

export type ReviewItem = {
  id: string;
  title: string;
  meta: string;
  kind: "Draft" | "Batch" | "Agent note";
  app: AppKey;
};

export const REVIEW_ITEMS: ReviewItem[] = [
  {
    id: "review-1",
    title: "Spring layers launch email",
    meta: "Studio · 3 claims need a source",
    kind: "Draft",
    app: "meridian",
  },
  {
    id: "review-2",
    title: "Enrichment batch · 48 records",
    meta: "Signals · 6 low-confidence matches",
    kind: "Batch",
    app: "slate",
  },
  {
    id: "review-3",
    title: "Churn note · Bright Loom",
    meta: "Journeys · agent recommends a save offer",
    kind: "Agent note",
    app: "slate",
  },
];

export type FlowNodeType =
  | "trigger"
  | "wait"
  | "rule"
  | "branch"
  | "send"
  | "agent"
  | "review"
  | "goal";

export type FlowNode = {
  id: string;
  type: FlowNodeType;
  title: string;
  detail: string;
  meta?: string;
  paths?: { label: string; nodes: FlowNode[] }[];
};

export type Journey = {
  id: string;
  name: string;
  app: AppKey;
  status: "live" | "paused" | "draft";
  goal: string;
  trigger: string;
  enrolled: number;
  completion: number;
  influenced: string;
  steps: FlowNode[];
};

export const JOURNEYS: Journey[] = [
  {
    id: "journey-bundles",
    name: "Abandoned bundle recovery",
    app: "meridian",
    status: "live",
    goal: "Recover 20% of dropped bundles",
    trigger: "Checkout abandoned, set value ≥ $80",
    enrolled: 428,
    completion: 62,
    influenced: "$18.4k",
    steps: [
      {
        id: "bundle-trigger",
        type: "trigger",
        title: "Bundle checkout abandoned",
        detail: "Fires from the storefront when a cart above $80 sits idle for 30 minutes.",
        meta: "Event · Meridian Supply",
      },
      {
        id: "bundle-rule",
        type: "rule",
        title: "Suppress recent buyers",
        detail: "Removes anyone who purchased in the last 14 days, plus internal test accounts.",
        meta: "Rule · 2 conditions",
      },
      {
        id: "bundle-wait",
        type: "wait",
        title: "Wait 2 hours",
        detail: "Sends only inside quiet hours, 9am to 8pm in the contact’s local time.",
        meta: "Delay · smart send",
      },
      {
        id: "bundle-email",
        type: "send",
        title: "Email · cart recap",
        detail: "Shows the three saved items, the set discount and the free-shipping threshold.",
        meta: "Email · voice-checked",
      },
      {
        id: "bundle-branch",
        type: "branch",
        title: "Opened within 24 hours?",
        detail: "Warm opens get a lighter nudge. Quiet contacts get one human-reviewed message.",
        meta: "Split · 2 paths",
        paths: [
          {
            label: "Yes · engaged",
            nodes: [
              {
                id: "bundle-yes-wait",
                type: "wait",
                title: "Wait 1 day",
                detail: "Holds until the next morning window opens.",
              },
              {
                id: "bundle-yes-send",
                type: "send",
                title: "Email · proof point",
                detail: "Three customer notes about the same set, no discounts mentioned.",
              },
            ],
          },
          {
            label: "No · quiet",
            nodes: [
              {
                id: "bundle-no-sms",
                type: "agent",
                title: "Agent · rewrite for SMS",
                detail: "Shortens the recap to two lines and keeps the voice profile.",
              },
              {
                id: "bundle-no-review",
                type: "review",
                title: "Human checkpoint",
                detail: "A discount may not send without an owner approval.",
              },
            ],
          },
        ],
      },
      {
        id: "bundle-goal",
        type: "goal",
        title: "Purchase recovered",
        detail: "Exits the journey and reports revenue back to the unified record.",
        meta: "Goal · 12.6% reached",
      },
    ],
  },
  {
    id: "journey-expansion",
    name: "Trial to team expansion",
    app: "slate",
    status: "live",
    goal: "Two or more seats within 14 days",
    trigger: "Trial started on any plan",
    enrolled: 196,
    completion: 48,
    influenced: "$9.2k",
    steps: [
      {
        id: "trial-trigger",
        type: "trigger",
        title: "Trial started",
        detail: "Captured from the product app with plan, role and workspace size.",
        meta: "Event · Slate Notes",
      },
      {
        id: "trial-agent",
        type: "agent",
        title: "Agent · build onboarding plan",
        detail: "Reads the workspace goal and drafts a three-step checklist for the admin.",
        meta: "Agent · 4 credits",
      },
      {
        id: "trial-send",
        type: "send",
        title: "In-app checklist",
        detail: "Shows the checklist inside the product, not as another email.",
        meta: "In-app · no credit cost",
      },
      {
        id: "trial-wait",
        type: "wait",
        title: "Wait 3 days",
        detail: "Skips weekends and pauses if the trial converts early.",
        meta: "Delay · 3 days",
      },
      {
        id: "trial-branch",
        type: "branch",
        title: "Invited a teammate?",
        detail: "The path changes the offer, not the message volume.",
        meta: "Split · 2 paths",
        paths: [
          {
            label: "Yes",
            nodes: [
              {
                id: "trial-yes-send",
                type: "send",
                title: "Email · team templates",
                detail: "Sends three shared templates that match the workspace use case.",
              },
            ],
          },
          {
            label: "No",
            nodes: [
              {
                id: "trial-no-send",
                type: "send",
                title: "Email · solo value recap",
                detail: "A short recap of what the admin finished alone, plus a share link.",
              },
            ],
          },
        ],
      },
      {
        id: "trial-goal",
        type: "goal",
        title: "Team seat added",
        detail: "Attributes expansion revenue to the journey and the triggering app.",
        meta: "Goal · 48% reached",
      },
    ],
  },
  {
    id: "journey-editorial",
    name: "Editorial welcome arc",
    app: "fieldnote",
    status: "live",
    goal: "Five reads in the first 14 days",
    trigger: "Newsletter signup from any page",
    enrolled: 1140,
    completion: 71,
    influenced: "$2.1k",
    steps: [
      {
        id: "editorial-trigger",
        type: "trigger",
        title: "Newsletter signup",
        detail: "Captures the referring essay so the welcome can match the reader’s entry point.",
        meta: "Event · Fieldnote",
      },
      {
        id: "editorial-welcome",
        type: "send",
        title: "Email · welcome essay",
        detail: "One hand-picked essay, no product pitch, plain text layout.",
        meta: "Email · voice-checked",
      },
      {
        id: "editorial-wait",
        type: "wait",
        title: "Wait 3 days",
        detail: "Avoids stacking two reads in the same inbox session.",
        meta: "Delay · 3 days",
      },
      {
        id: "editorial-agent",
        type: "agent",
        title: "Agent · pick two reads",
        detail: "Chooses the next two essays from topics the reader already finished.",
        meta: "Agent · 2 credits",
      },
      {
        id: "editorial-send",
        type: "send",
        title: "Email · reading list",
        detail: "Two links, one sentence of context each, no tracking pixels.",
        meta: "Email · voice-checked",
      },
      {
        id: "editorial-goal",
        type: "goal",
        title: "Fifth read completed",
        detail: "Marks the reader as habitual and offers the archive.",
        meta: "Goal · 71% reached",
      },
    ],
  },
  {
    id: "journey-renewal",
    name: "Renewal risk balm",
    app: "meridian",
    status: "paused",
    goal: "Save 30% of at-risk accounts",
    trigger: "Usage drops 40% over ten days",
    enrolled: 74,
    completion: 22,
    influenced: "$6.8k",
    steps: [
      {
        id: "renewal-trigger",
        type: "trigger",
        title: "Usage drops 40%",
        detail: "Compares a rolling ten-day window against the prior month.",
        meta: "Signal · Meridian Supply",
      },
      {
        id: "renewal-review",
        type: "review",
        title: "Owner sign-off",
        detail: "The account owner reviews the agent’s findings before any message sends.",
        meta: "Human checkpoint",
      },
      {
        id: "renewal-agent",
        type: "agent",
        title: "Agent · draft a save offer",
        detail: "Uses last quarter’s winning offer, capped at one incentive per account.",
        meta: "Agent · 8 credits",
      },
      {
        id: "renewal-send",
        type: "send",
        title: "Email · owner note",
        detail: "Plain note from the account owner, not a campaign template.",
        meta: "Email · voice-checked",
      },
      {
        id: "renewal-goal",
        type: "goal",
        title: "Renewal secured",
        detail: "Closes the risk flag and writes the outcome back to the record.",
        meta: "Goal · 22% reached",
      },
    ],
  },
];

export const CREDITS = { used: 1240, cap: 2000, resetInDays: 18 };

export const APP_SPEND: { app: AppKey; used: number; cap: number }[] = [
  { app: "meridian", used: 520, cap: 800 },
  { app: "slate", used: 430, cap: 650 },
  { app: "fieldnote", used: 290, cap: 450 },
];

export type RuleCheck = {
  id: string;
  name: string;
  detail: string;
  enabled: boolean;
  last: string;
  tone: "ok" | "watch";
};

export const RULE_CHECKS: RuleCheck[] = [
  {
    id: "rule-tone",
    name: "Tone drift guard",
    detail: "Flags drafts that drift more than 15% from the active voice profile.",
    enabled: true,
    last: "4 drafts checked today",
    tone: "ok",
  },
  {
    id: "rule-citation",
    name: "Citation required",
    detail: "Blocks performance claims that do not link to a proof point.",
    enabled: true,
    last: "2 claims held for review",
    tone: "watch",
  },
  {
    id: "rule-pii",
    name: "Context redaction",
    detail: "Masks emails and phone numbers before records reach an agent.",
    enabled: true,
    last: "18 fields redacted this week",
    tone: "ok",
  },
  {
    id: "rule-review",
    name: "Review before publish",
    detail: "Every outbound asset waits for a named human approver.",
    enabled: true,
    last: "12 items in the queue",
    tone: "ok",
  },
];

export const AUDIT_LOG = [
  { id: "audit-1", action: "Approved spring layers email", who: "Maya O.", when: "18m ago", state: "approved" },
  { id: "audit-2", action: "Held claim without a source", who: "Citation guard", when: "1h ago", state: "held" },
  { id: "audit-3", action: "Enriched 48 records", who: "Enrichment agent", when: "3h ago", state: "auto" },
  { id: "audit-4", action: "Paused renewal journey", who: "Devon R.", when: "Yesterday", state: "paused" },
  { id: "audit-5", action: "Published voice profile v4", who: "Maya O.", when: "2d ago", state: "approved" },
];
