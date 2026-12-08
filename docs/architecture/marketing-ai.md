# Marketing AI — implementation plan

Status: implemented (v1)
Owner: engineering
Last updated: 2026-12-07

## 1. Objective

Turn the existing interactive prototype into a working, self-hosted marketing platform with
four real loops:

1. Capture intent signals across multiple sites/apps and keep one contact record.
2. Run event-driven journeys with waits, rules, branches, sends and human review.
3. Generate governed marketing copy from a stored brand voice and knowledge base.
4. Enforce usage budgets, review rules and a durable audit trail.

The product is named **Marketing AI**. No third-party product names appear in the product UI.

## 2. Research summary

The three reference platforms are not open source. Their exact source is not public; the
following is drawn from engineering blogs, developer documentation, API references, help
centres and job descriptions, and is used as a pattern library rather than copied code.

### 2.1 CRM + agents

- Backend services are predominantly Java; agents live inside the same services and use
  existing RPCs as tools.
- A shared agent harness provides model-agnostic transcripts, tool search, "skills" packaged
  as markdown with tool metadata, a virtual filesystem of CRM context, and durable
  conversation checkpoints so an agent can pause for human approval and resume.
- Context is split into a foundation layer (company, ICP, brand voice) plus per-agent context.
- Actions are permissioned; reads and writes are distinct; every write is audited.
- An MCP server exposes CRM tools to external assistants with OAuth and per-user permissions.

**What we implement:** a practical subset — a model-agnostic generation adapter, a stored
context layer (voice, knowledge, guardrails), server-side permission scoping by account and
workspace, human approval checkpoints, and an audited action log. A full agent harness with
skills/tool search is out of scope for v1 and documented as a later milestone.

### 2.2 Marketing automation

- Legacy PHP/Laravel monolith plus Python and Java services; React/Ember front ends.
- MySQL/Aurora as the transactional store (one schema per customer at very large scale),
  Redis, SQS/Kinesis, Kubernetes.
- Automation is event-driven: site tracking, custom events, purchases, tags and deal changes
  act as triggers. Webhooks are outbound; inbound data arrives through APIs/forms.
- Split actions: conditional multi-branch, percentage split tests, "split until" rules.
- Predictive sending queues a send to the contact's best historical open window, with a 10%
  exploration slice to keep learning.
- Journeys have wait steps, goals, if/else branches, tags/field updates and channel actions.

**What we implement:** an event ingestion API, a durable enrollment/step engine with waits,
rules, branches, sends and goals, an outbox with a provider adapter, and a per-contact
"best hour" heuristic for simulated send-time selection. True at-scale queues and exploration
testing are deferred.

### 2.3 Brand content platform

- Model-agnostic "AI engine" routes each use case to a suitable model; it is not a raw
  passthrough to one vendor.
- A context layer stores brand voice, audiences, style guide, product facts and knowledge.
  Generation is grounded in that context and checked against it.
- Knowledge connectors keep context fresh; agents map to pipeline stages (plan, create,
  adapt, activate, measure).
- MCP exposes brand voices, audiences, knowledge search and generation tools to external agents.
- Governance: roles, scoped API tokens, audit logs, review flags for off-brand language.

**What we implement:** a stored voice profile and knowledge base, an OpenAI-compatible model
adapter with a deterministic local fallback, server-side brand/claim checks, draft approval,
repurposing, and per-account generation usage metering. Image generation, localization and
external MCP are later milestones.

## 3. Target architecture

Modular monolith on the existing Next.js 16 / React 19 stack.

```
Browser ── React client (one authenticated app shell)
   │  fetch (same-origin, session cookie)
   ▼
Next.js route handlers (auth, bootstrap, domain actions, inbound events, cron)
   │
   ├── domain services: workflow engine, AI drafts, guardrails, analytics, email
   ├── SQLite (node:sqlite, WAL) — accounts, users, workspaces, contacts, events,
   │   journeys, steps, enrollments, messages, drafts, reviews, usage, audit
   └── providers: OpenAI-compatible API (optional), Resend (optional), local fallbacks
```

Decisions:

- **SQLite via `node:sqlite`** keeps the app dependency-free and genuinely persistent for
  self-hosting. The data layer is isolated so it can move to Postgres/D1 later.
- **Modular monolith** over microservices: the workload and team size do not justify
  distributed infrastructure. Queue semantics are modelled with due timestamps.
- **No fake integrations.** If `AI_API_KEY` or `EMAIL_API_KEY` is absent, the app labels the
  local generator/outbox clearly and still completes the workflow. Adding a key switches to
  the real provider without code changes.
- **In-process ticker** (`instrumentation.ts`) plus `POST /api/cron/tick` for an external
  scheduler. The client also pings the tick endpoint while open so waits advance in preview.

## 4. Data model

| Table | Purpose |
|---|---|
| `accounts` | Tenant boundary |
| `users` | Email/password accounts, scrypt hashes |
| `sessions` | HttpOnly cookie sessions |
| `workspaces` | One per site/app, accent, API key, agent cap |
| `contacts` | Unified record, intent, stage, enrichment, owner, value |
| `events` | Raw behavioural signals, page/product/app events |
| `journeys` | Name, trigger event, status, goal |
| `journey_steps` | Tree: parent, branch label, order, type, config JSON |
| `enrollments` | Contact in journey, next step, due time, status, branch return |
| `messages` | Outbox and sent messages, channel, provider, status |
| `drafts` | Generated copy, checks, approval, assets |
| `voice_profiles` | Tones, banned phrases, reading level |
| `knowledge` | Approved context entries used in prompts |
| `review_items` | Human checkpoints linked to a draft or enrollment |
| `agent_tasks` | Background task cards and run status |
| `rules` | Guardrail toggles |
| `guardrail_settings` | Budget cap, pause threshold, pause switch |
| `usage_ledger` | Credit spend per account/workspace |
| `audit_log` | Durable action trail |

Every row carries `account_id` (directly or through its parent). All reads and writes are
scoped by the session's account.

## 5. Workflow semantics

An enrollment stores the **next** step to execute, a due timestamp, and an optional branch
return step.

- **trigger** — not executed; entry point and event key.
- **wait** — sets `next_run_at = now + hours` (test runs use seconds).
- **rule** — evaluates a contact field; false exits the enrollment.
- **branch** — evaluates a condition and moves into the first child of the matching label.
  When a branch path ends, the engine resumes at the step after the branch.
- **send** — writes a message; calls the email adapter (outbox or Resend); continues.
- **agent** — performs a defined action (enrich, draft, summarise), spends credits, continues.
- **review** — creates a review item and parks the enrollment as `awaiting_review`; approval
  resumes it, "request changes" exits it.
- **goal** — completes the enrollment.

The engine processes a bounded number of steps per enrollment per tick, records failures on
the enrollment, and is safe to run concurrently because it updates with status guards.

## 6. AI layer

- `AI_API_KEY`, `AI_BASE_URL` (OpenAI-compatible) and `AI_MODEL` configure the provider.
- Without a key, a deterministic local generator produces channel/tone-aware copy from the
  brief and stored knowledge. The UI shows which provider produced the draft.
- The prompt includes voice tones, banned phrases, reading level and up to five knowledge
  entries; the response must be JSON with subject, paragraphs and CTA.
- Server-side checks always run after generation: banned phrasing, unsourced numeric claims,
  reading level, voice match, human checkpoint.
- Draft generation costs 6 credits; repurposing costs 6 credits. Spend is enforced by the
  guardrail service before work starts.

## 7. Delivery and integrations

- `POST /api/v1/events` accepts `{ email, name, type, label, value, properties }` with a
  per-workspace bearer key. It upserts a contact, records the event, updates intent and
  auto-enrolls matching live journeys.
- `EMAIL_API_KEY` enables the Resend adapter; otherwise messages are written to a labelled
  local outbox. `EMAIL_FROM` sets the sender.
- API keys are generated per workspace and can be rotated from the Guardrails screen.
- A CSV usage export is available from Guardrails.

## 8. Security and tenancy

- Passwords: scrypt with per-user salt, constant-time comparison.
- Sessions: 32-byte random tokens, HttpOnly, SameSite=Lax, Secure in production, 30 days.
- Mutations require a same-origin `Origin` header when authenticated by cookie.
- External API uses hashed API keys? v1 stores the key to allow display; rotation supported.
- Every mutation is authorised against the session account, not a client-supplied account id.
- Inputs are validated and clamped (intent 0–100, credits, limits, enum values).
- No provider key ever reaches the browser; only provider names are exposed.

## 9. UI changes

- `/` becomes the authenticated product. `/login` and `/signup` are added. `/hub` redirects.
- Branding becomes **Marketing AI**; the wordmark, metadata, login screen and footer change.
- The shell loads a server-rendered bootstrap payload and refreshes it after each action.
- Overview: real KPIs, agent runs, review decisions, intent feed.
- Signals: real contacts, enrichment, enrollment, draft outreach.
- Journeys: real status changes, test runs, step editing, step creation.
- Studio: server drafts, voice persistence, knowledge entries, approval, repurposing.
- Guardrails: persisted settings, caps, rules, audit, API keys, provider status, CSV export.

## 10. Milestones and acceptance

1. **M1 — Foundation:** schema, seed, auth, session, bootstrap, login/signup. App loads real
   data for the demo account and new signups get their own seeded workspace.
2. **M2 — Core loops:** enrich, enroll, journey tick, messages, reviews, credits, audit.
3. **M3 — Content:** provider adapter, local fallback, checks, persistence, approval,
   repurpose, knowledge/voice editing.
4. **M4 — Operations:** event API, API keys, caps/rules persistence, CSV export, ticker,
   cron endpoint, tests, docs.

Acceptance for v1: a new user can sign in, switch workspaces, ingest an event for a contact,
enrol them in a live journey, watch a message appear in the outbox after its wait, approve a
review to resume the enrollment, generate and approve an on-brand draft, toggle a guardrail,
and see all of it persisted after a server restart.

## 11. Configuration

```
DATABASE_PATH=.data/marketing-ai.db
SESSION_COOKIE=marketing_ai_session

# Free drafting: Groq (preferred when present)
GROQ_API_KEY=
AI_MODEL=              # optional override, defaults to openai/gpt-oss-120b
AI_BASE_URL=           # optional override for AI_API_KEY providers
AI_API_KEY=            # optional OpenAI-compatible fallback

# Free delivery: Brevo (preferred when present)
BREVO_API_KEY=
EMAIL_FROM=Marketing AI <hello@example.com>
EMAIL_API_KEY=         # optional Resend fallback (requires verified domain)

CRON_SECRET=           # optional, protects /api/cron/tick
```

Groq is selected whenever `GROQ_API_KEY` is present and uses
`https://api.groq.com/openai/v1` with `openai/gpt-oss-120b`. Brevo is selected
whenever `BREVO_API_KEY` is present. Without either, the app uses the labelled
local generator and outbox.

## 12. Verification (December 2026)

Run against the production build on Node 24:

- `npm run lint`, `npm run typecheck`, `npm run build` all pass.
- Unauthenticated `/` redirects to `/login`; demo login (`maya@marketing.ai` / `demo1234`)
  renders the dashboard from server data.
- Draft generation, agent task execution, review approval and credit accounting persist in
  SQLite; the win-back agent run charged only its task cost.
- `POST /api/v1/events` upserts a contact, records the signal and returns `401` for a bad key;
  CORS preflight returns `204`.
- Signup creates an isolated account with its own seeded workspaces and no demo contacts;
  unauthenticated bootstrap returns `401`; a foreign origin on `/api/actions` returns `403`.
- Journey test runs use simulated delivery and never call the email provider.

Not verified in this environment: a live model provider, Resend delivery, and browser-level
interaction. Both provider adapters are selected only by environment variables.

## 14. Explicitly out of scope for v1

Visual drag-and-drop canvas, real-time collaborative editing, Postgres/queue-backed workers,
OAuth/SSO, roles beyond owner, localization, image generation, external MCP server, A/B
experiment statistics, deliverability tooling, and landing-page/form builders. The schema and
service boundaries leave room for each.

## 15. Social publishing

A fifth loop runs alongside the marketing engine: research a story, draft platform-native
posts, render a vertical video, then schedule or publish it.

| Step | Module | What happens |
|---|---|---|
| Research | `src/lib/server/research.ts` | Fetches public RSS/Atom feeds, de-duplicates against stored stories, and asks the configured model for an angle and a relevance score. Costs 2 credits per sweep. |
| Draft | `src/lib/server/social.ts` | One model call returns an X post, a Facebook post, a TikTok caption and a video script (hook, beats, CTA). Costs 4 credits. |
| Video | `src/lib/server/video.ts` | Renders a silent 1080x1920 H.264 MP4 with timed caption scenes using the bundled `ffmpeg-static` binary and the Poppins files in `public/social/fonts`. |
| Publish | `social.ts` | Posts through the platform API with the connected account's token, or blocks the post with an explicit reason. |
| Schedule | `instrumentation.ts` | The ticker publishes scheduled posts when they come due. |

Tables: `social_accounts` (platform, handle, external id, token), `social_posts` (body, script,
status, schedule, media, external id), `research_items` (source, title, url, summary, angle,
score). Tokens are stored server-side and never included in the bootstrap payload.

Configuration: `SOCIAL_RESEARCH_FEEDS` overrides the default feeds; `FFMPEG_PATH` overrides the
bundled binary. Rendered videos live in `.data/social/` and are streamed by
`GET /api/social/media/:file` (session required, Range supported).

### Platform constraints (verified December 2026)

- **X** — the free API tier no longer exists. Posting is pay-per-use (about $0.015 per post,
  $0.20 when the post contains a URL) and needs purchased credits, so automated posting is not
  free.
- **TikTok** — the Content Posting API can be used by an unaudited app, but every upload is
  forced to `SELF_ONLY` viewership and accounts must be private at posting time. Public posting
  requires an app audit.
- **Facebook** — a Page access token with `pages_manage_posts` posts to a Page you administer;
  no app review is needed for your own Page.
- **Account creation is deliberately not automated.** X, Meta and TikTok require human
  verification (phone, captcha, identity) and their terms forbid programmatic sign-up. Connect
  an account you created yourself.
- Video is silent caption footage. Voiceover would need a TTS provider; the local option is
  Piper, which is not installed here.

## 17. Post graphics

`src/lib/server/graphics.ts` draws a deterministic 1080×1350 SVG card per post: the workspace
accent, the brand name, the story headline wrapped to the card, the source line and the brand
one-liner. Nothing is generated by a model, so a card costs no credits and never invents copy.

- `social.card` writes the card to `.data/social/cards/<postId>.svg` and stores `card_path`.
- `GET /api/social/card/<id>` serves it only when the signed-in account owns a post with that
  `card_path`, with `image/svg+xml`, a restrictive CSP and a private cache.
- The queue shows a thumbnail and a make/re-make button. Cards are SVG, not raster: publishing them
  as photo attachments needs an image conversion step, which is deliberately out of scope until a
  connected platform can actually accept an upload.

## 18. Calendar and autopilot

`src/lib/server/autopilot.ts` turns the social surface from on-demand into a weekly cadence.

- `autopilot_settings` holds enabled, posts per week (1–21), require-approval, target workspace,
  last run and last result. `content_slots` holds platform + weekday (1 = Monday) + UTC hour.
- Enabling autopilot with no slots inserts seven defaults (X Mon/Wed/Fri 09:00, Facebook Tue/Thu
  10:00, TikTok Wed/Sat 17:00 UTC). Slots can be added and removed individually.
- `runAutopilot` counts posts already scheduled or awaiting approval in the next seven days and
  only fills the deficit. It reuses unused research first and runs a research sweep only when the
  idea queue is empty. Each story produces its three platform posts; each post takes the next free
  slot for its platform, at least 20 minutes ahead.
- With approval on, filled posts are `pending_review` and cannot publish until approved. With it
  off they are `scheduled` and the ticker publishes them.
- Runs are triggered by the in-process ticker at most every four hours per account, or manually with
  `autopilot.run` (which works even while autopilot is paused). A run stamps `last_run_at` before it
  spends anything, is single-flight per account, writes the true outcome to `last_result`, and retires
  a story only when it actually produced a scheduled post.
- Slots are unique per account, platform and minute. The index is created defensively at boot: if an
  older database already contains a collision, the extra rows are released back to drafts instead of
  failing startup. Manual scheduling checks the same rule and explains the conflict instead of erroring.

## 16. Brand onboarding

`src/lib/server/brand.ts` turns a website into the context every generator already reads.

- `normalizeWebsite` rejects non-http(s) schemes, credentials in the URL, non-standard ports and
  private/loopback/link-local hosts. Redirects are followed manually (max 3) and re-validated on
  every hop, so a public URL cannot bounce the server into its own network.
- The crawler reads the homepage plus up to three same-origin pages whose path matches
  about/company/pricing/services/products/solutions, skipping deeper blog paths. Pages are capped
  at 400k characters of HTML and 6k characters of text; total prompt input is capped at 20k.
- The model returns name, one-liner, audience, pillars, keywords, offers, four tone scores and a
  reading level. Every field is clamped and validated server-side; when the provider is missing or
  fails, a deterministic local extractor fills the same shape.
- Persistence: `brand_profiles` (one row per account), the shared `voice_profiles` row (tones and
  reading level), and four `Brand · …` knowledge entries. Re-analysis replaces only the
  `Brand · ` entries, so hand-written knowledge survives.
- Cost: 5 credits, charged only after the site was read successfully. The action writes an audit
  entry and returns a summary message.
- Consumers: research scoring adds brand keywords, the research angle prompt and the social draft
  prompt both receive the brand brief, and `ai.ts` now orders brand knowledge first so the
  analysed positioning is never dropped from the eight-entry prompt window.

### Grounding guards on generated social copy

An external story must never become a fake brand announcement. Three layers enforce this:

1. The prompt states the story is third-party news and forbids implying the brand is involved.
2. `ungroundedAnnouncement` is a deterministic check for announcement verbs (launch, announce,
   integrate with, partner with) combined with the brand name and absent from the sources.
3. The model must return a `claims` array, each claim quoting an exact source phrase. A
   deterministic check requires 80% of that phrase's words to appear in the story, brand profile or
   approved knowledge. Unsupported claims trigger one corrective rewrite; if any survive, the post
   falls back to conservative per-platform copy built from the story's own title and summary, and
   the UI says so. If the model returns no citations, the copy is kept but reported as not
   independently verified. No second model call is used, so the guard cannot be disabled by rate
   limits.
