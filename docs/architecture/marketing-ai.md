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

# Free external replies: Bluesky (no developer app, no review, no fee)
BLUESKY_HANDLE=        # your handle, like name.bsky.social
BLUESKY_APP_PASSWORD=  # app password from bsky.app/settings/app-passwords
BLUESKY_SERVICE=       # optional, defaults to https://bsky.social
```

**Daily backup.** The ticker writes one copy of the database a day to
`.data/backups/marketing-ai-YYYY-MM-DD.db`, runs `PRAGMA integrity_check` on the copy before it
keeps it, and deletes all but the newest 14. The copy is made with `VACUUM INTO`, so changes
that are still in the write-ahead log are included and the copy is one consistent file.
A deploy archive must never contain `.data`: it would overwrite the live database on start.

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
- Two gates run before anything is drafted. An account that still holds sample data
  (`accounts.is_sample = 1`) cannot enable or run Autopilot. An account with no brand profile cannot
  enable or run it either, because a draft must name the business it writes for. `sample.clear`
  (`src/lib/server/sample.ts`) removes the seeded journeys, research, drafts and other seed rows,
  keeps the brand profile, the posts and the collected visits, pauses Autopilot and clears the flag.
  The browser asks once, naming the demo contacts, journeys, research and drafts that go. The
  button sits on the sample-data badge in the header. The flag is set once, when an older database
  first gets the column, so a cleared account stays cleared across restarts.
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

An external story must never become a fake brand announcement, and a story fact must never sit in
the same sentence as a brand offer. Four layers enforce this:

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
4. `mixedStoryBrandSentences` splits every post and the video script into sentences. It builds two
   word sets from the real inputs: story-only words (title and summary minus brand text) and
   brand-only words (brand brief and approved knowledge minus story text). A sentence with two or
   more story-only words plus any brand signal (brand name, a brand-only word, or a sales phrase
   such as "our pricing" or "book a demo") is a mix and is blocked. When the story is about the
   brand itself, only a first-person sales line counts, so real reporting on the brand still
   passes. A mix triggers the same single corrective rewrite, then the conservative fallback. The
   prompt also asks for brand facts and story facts in separate paragraphs.

## 19. Live radar, hook testing and outbound automation

Three additions close the gap between "draft on demand" and a fast social desk.

### 19.1 Radar (`src/lib/server/radar.ts`)

- `radar_terms` holds up to 12 watched terms per account, each tagged brand, competitor or topic.
- A scan reads every term from five keyless public sources: Bluesky public search, Reddit search
  JSON, Hacker News search, Google News RSS and Mastodon public search. No API key, no model call,
  no credit cost.
- Each source is independent. A blocked or slow source is skipped and named in the result; the scan
  still saves what the other sources returned.
- `radar_hits` is unique per account and URL, so repeat scans add only new items. Each hit carries a
  score built from term matches, freshness and engagement.
- `radar.draft` turns one hit into a `research_items` row (reusing an existing row when the URL is
  already known) and then calls the normal compose path, so radar drafts pass through the same
  claim checks as any other post.
- Rate limits: 4 terms per scan and 40 new hits per scan. These are datacentre-friendly limits.
  Reddit and Bluesky can answer 403 to datacentre IPs; the scan reports them as blocked.

### 19.2 Hook testing (`social.hooks`)

- One model call writes five opening lines for a chosen story, each with a different opening move:
  plain statement, number, question, contrast, direct address. Cost: 1 credit.
- Every hook gets a deterministic score (length, question form, a number, no hype words), so the
  list is ranked even when the model is unavailable. If no model answers, five local hooks are
  written instead.
- Regenerating replaces the previous hooks for the same story. Hooks show under the story card.

### 19.3 Candid tone

The compose prompt now asks for a candid, direct voice: short sentences, active voice, and a ban on
hype words (unlock, leverage, game-changer, revolutionise, elevate, supercharge).

### 19.4 Outbound webhook (`src/lib/server/integrations.ts`)

- `integration_settings` holds one webhook URL per account, saved from Social.
- The URL must be public http(s), with no credentials and no private, loopback or link-local address.
- Each successful publish sends `post.published` with the platform, post id, public URL and body.
  The call has a 5 second timeout and never fails or delays the publish result.
- This is the free path to Zapier, Make, n8n or a custom endpoint.

## 20. Hashtags and brand colours

### 20.1 Hashtags on every draft (`src/lib/server/hashtags.ts`)

- Tags are built from the saved brand keywords, the content pillars and the proper nouns in the
  story headline. No model call, no invented topic words.
- Counts: X gets 2, Facebook 3, TikTok 5. Each tag is one camel-cased token, at most 24 characters.
  A block list drops spam tags such as `#fyp`, `#viral` and `#followforfollow`.
- `appendHashtags` only adds tags while the whole post still fits the platform limit, so an X post
  never crosses 280 characters.
- The tags used are stored in `social_posts.script_json` under `hashtags`, so the UI can show them
  later without re-parsing the body.
- This runs on the normal compose path and on the autopilot path, because both use it.

### 20.2 Brand colours from the analysed site (`brand.ts`)

- `extractPalette` reads hex and `rgb()` values from the homepage and up to two same-origin
  stylesheets (capped at 250 KB and 6 seconds each).
- Near-white, near-black and low-saturation colours are dropped, so the result is a brand colour and
  not the page background or grey body text. The most used remaining colour wins.
- A very dark pick is lifted toward white, because the card and the video sit on a near-black
  background.
- The colour is saved in `brand_profiles.colors_json`. A re-analysis that finds no colour keeps the
  old value instead of wiping it.
- A person can override the colour or clear it with `brand.color` in the Brand panel; a cleared
  colour falls back to the workspace accent.
- The card (`graphics.ts`) and the video (`renderSocialVideoAction` → `renderVideo`) use the brand
  colour first and fall back to the workspace accent.

## 21. Instagram and YouTube Shorts publishers

### 21.1 Five channels (`src/lib/server/social.ts`)

- `PLATFORM_CHANNELS` now holds X, Facebook Page, TikTok, Instagram and YouTube Shorts.
  Each entry carries the label, the short chip label, the caption limit, an honest note, the
  official documentation link, the one-time setup steps and the input fields the card shows.
- `SocialChannel` in `src/lib/types.ts` carries the same fields to the browser, so the
  Connections panel renders its own form and setup list from one source of truth.
- Drafting one story now writes five platform-native posts in one model call: X, Facebook,
  TikTok, Instagram (a strong first line then short lines) and YouTube (a title line, a blank
  line, then a description). Hashtags: Instagram 8, YouTube 4.
- The video is offered on every channel whose `video` flag is true: TikTok, Instagram and
  YouTube. `renderSocialVideoAction` renders the same 1080x1920 caption video for all three.
- Autopilot renders media as it queues each post: a video for TikTok and YouTube, the 5 cards for
  X, Facebook and Instagram. A scheduled post is then publishable with nobody watching. A render
  failure is added to the run result and does not stop the queue.

### 21.2 What each connection needs

- Instagram: a professional (Business or Creator) account linked to a Facebook Page, a Meta app
  with `instagram_basic`, `instagram_content_publish` and `pages_show_list`, a long-lived access
  token and the numeric Instagram user ID. The token lasts 60 days; connecting again replaces it.
- YouTube: a Google Cloud project with the YouTube Data API v3, an OAuth client, and a refresh
  token with the `youtube.upload` scope. The app trades the refresh token for an access token on
  every upload, so nothing expires after an hour.
- `connectionReady()` decides whether a stored connection can publish. YouTube needs the client
  ID, client secret and refresh token; Instagram and Facebook need a token and an id; X and
  TikTok need a token. A connection that is missing a field is treated as not connected, and the
  post is marked `blocked` with a plain reason.

### 21.3 Instagram publishing (`postToInstagram`)

- Meta fetches the media itself, so the app must be reachable on a public https address.
  `PUBLIC_BASE_URL` supplies it. When it is missing or not https, the publish stops before any
  network call and says exactly which secret to set.
- Carousel: one child container per rendered card (`is_carousel_item=true`, up to 10), then a
  `CAROUSEL` parent with `children` and the caption, then `media_publish`. Meta fetches the images
  and answers "media not ready" if the publish comes first, so the parent is polled like a Reel.
- Meta accepts JPEG images only. `jpegCard()` in `graphics.ts` writes a JPEG twin next to every
  PNG card with the bundled ffmpeg (`-nostdin -q:v 2`, about 60-75 KB), keeps it under Meta's
  8 MB limit, and the publisher sends the `.jpg` URL. `GET /api/public/card/<name>.jpg` serves it.
- Graph API version: `META_GRAPH_VERSION`, default `v25.0` (supported to July 2028). v21.0 is
  removed on 21 January 2027, so the old hard-coded version had a shelf life.
- Reels: a `REELS` container with `video_url` and `share_to_feed=true`, then a bounded poll of
  `status_code` (10 tries, 3 seconds apart) before `media_publish`.
- Public files: `/api/public/card/[id]` and `/api/public/video/[id]` serve a card or a render to
  a fetcher with no session. The credential is the post's own `public_key`, 64 random hex
  characters, generated on first use. A wrong key, a missing key or a file that the post does not
  list returns 404. The video route supports `Range` and `HEAD`.
- After publishing, the permalink is read from the media object and stored as the post URL.
- Token lifetime: Meta long-lived tokens last 60 days. Connecting validates the pasted token with
  a read (`GET /{ig-user-id}?fields=id,username`) and keeps the username as the handle. It does not
  refresh on connect: Meta refuses a refresh of a token younger than 24 hours, and a new token must
  connect at once. A publish with no known expiry, or under five days left, tries a refresh and
  saves the new token and `social_accounts.expires_at`; a refused refresh is only logged, because
  the stored token may still work. The connection card shows the days left when they are known.
- A post with a rendered video publishes as a Reel; the 5 cards are the carousel used only when no
  video exists. The post card says this under the buttons.

### 21.3a A hang in the card renderer

- `buildSlides` filled the three body cards with `while (middle.length < 3) uniquePush(...)`.
  A body with no line longer than 24 characters had only the headline to offer, the duplicate was
  refused, and the loop never ended. It now stops when a pass adds nothing. Found while testing
  the JPEG path; the render returns five cards again.

### 21.4 YouTube publishing (`postToYouTube`)

- `youtubeAccessToken` calls `https://oauth2.googleapis.com/token` with the stored client ID,
  client secret and refresh token. A rejected refresh token comes back as a readable error.
- Upload is the resumable protocol in two steps: an init request that returns a `Location`, then
  one `PUT` of the whole mp4. Title is the first line of the post, clipped to 100 characters,
  with `#Shorts` added. Description is the full post with `#Shorts`.
- Google returns the real privacy of the upload. When it is not `public` (an unaudited API
  project in Testing mode), the success message says so and points to YouTube Studio. The app
  never claims a public video when Google kept it private.

### 21.5 Verified behaviour

- Cards render for an Instagram draft: 5 PNG at 1080x1350.
- With no connection: "No Instagram account is connected." With no `PUBLIC_BASE_URL`, and with
  an http one: the message names the secret. With an https base and a bad token, the real Graph
  call returns "Malformed access token".
- YouTube with bad credentials returns "Google rejected the refresh token: The OAuth client was
  not found." A 12 second Short rendered before that call.
- The public card route returns 200 `image/png` with the right key and 404 with a wrong or
  missing key. The public video route returns 200 `video/mp4` with the right key and 404
  otherwise.
- Connect with a malformed Instagram token: "Instagram rejected the token: Malformed access
  token". With cards and a video on the same post, the publish tries the Reel, not the cards.
- Not tested: a real publish with real accounts, and a full autopilot run on a live brand. No
  platform token exists in this environment.
- JPEG pass: each card gets a `.jpg` twin (58-75 KB) next to the PNG. The public route answers
  200 `image/jpeg` for the JPEG with the right key, 200 `image/png` for the PNG, and 404 for a
  wrong or missing key. With a stored token that has 30 days left, the publish skips the refresh
  and Meta answers "Malformed access token", so the request carried the JPEG URL. With an expired
  token, the refresh is attempted and its failure is reported.
- Autopilot run on a real brand row with five free slots queued all five channels from one
  story: X, Facebook and Instagram got 5 cards each, TikTok and YouTube got a rendered video,
  every post was `pending_review` at its own slot, and no post carried an error. With a weekly
  quota of 3 the run placed only 3, because the quota is the cap, not a per-story width.
- Autopilot now renders media as it queues, records a render failure on the post's `error` and in
  the run message, and takes one draft per channel instead of the old `LIMIT 3`.

## 22. Agent index (`public/llms.txt`)

- `public/llms.txt` is the plain-text index an assistant reads first. It is served at `/llms.txt`
  with `Content-Type: text/plain`. It states the pages, the six workspace sections, the five
  social channels with their real limits, the event API contract, and the operational facts.
- The links are root-relative because no canonical domain is in the repo. The file says they are
  relative to the origin that serves it, which is `APP_URL`.
- The file repeats the data rule: every number comes from the database, sample records say so, and
  the index never claims a publish that did not happen.

## 23. Two defects found while reviewing the running app

### 23.1 No hydration behind a proxy (`ALLOWED_DEV_ORIGINS`)

- `next dev` blocks its own dev resources, including the HMR client, when the request comes from an
  origin that is not listed. Under the preview proxy every chunk still answered 200, but React
  never attached: the server HTML was readable and no click worked. The Social tab looked broken.
- `next.config.ts` now reads `ALLOWED_DEV_ORIGINS` (hostnames, comma separated) and passes it to
  `allowedDevOrigins`. The production build was never affected; it hydrates normally.
- A plain page load shows the defect if you watch it: zero `__react` keys on the root element and a
  502 on `/_next/hmr` in the console.

### 23.2 Every save refused behind a proxy (`ALLOWED_ORIGINS`, `sameOrigin`)

- `sameOrigin()` compared the request `Origin` with the `Host` header only. A proxy that rewrites
  `Host` (the preview proxy does: it sends `Host: 10.90.216.107:3000` and no forwarded header)
  made every POST answer 403 "Cross-origin request blocked." in the browser, while the same call
  from localhost worked. No button in the workspace could save.
- The check now accepts the origin when it matches the `Host` header, `x-forwarded-host`, the URL
  Next.js sees, `APP_URL`, `PUBLIC_BASE_URL` or `ALLOWED_ORIGINS`. A cross-site browser request
  cannot add `x-forwarded-host` without a CORS preflight, so the CSRF guard still holds.
- Verified: after the change `POST /api/actions` returns 200 through the proxy and the toast reads
  "Sources synced · no conflicts found". A different origin still gets 403.

### 23.3 Dead clone CSS

- `src/app/globals.css` still carried the HubSpot and ActiveCampaign clone blocks, including three
  `@font-face` rules for font files that the site cleanup had deleted. Every page load asked for
  them and got two 404s. The clone blocks also overrode `body` with a cream background and the
  HubSpot font, which fights the dark workspace.
- The clone blocks are removed. The file now stops after the theme and the base layer. The app
  styles live in `src/app/hub/hub.css` and are unchanged.

## 24. Current marketing, and a video that moves

### 24.1 The playbook (`playbook.ts`)

- `playbook.ts` holds what the writer is told about marketing in 2026: where distribution went
  (interest-based, so the first two seconds decide reach), what readers rank first (education about
  the product, then behind-the-scenes, then selling), hook rules from creators who publish their
  own method (state the fact, no tease, odd numbers, name the third party), the four-beat post
  shape, format facts and the reuse rule.
- Every line has a named source in the file header, so a claim can be checked or replaced.
- `playbookBrief()` is added to every draft prompt and to the hook prompt. The writer also gets
  today's date, so copy is written in the present tense.

### 24.2 Trends and recency (`research.ts`)

- `https://trends.google.com/trending/rss?geo=US` is fetched on every research sweep. Free, no key.
- `parseTrends` reads each trending search, its traffic figure and the news article that drove it.
  `relevantTrends` keeps only the terms that share a word with the brand's keywords, pillars or
  audience. An unrelated trend is dropped, never forced into a post.
- A dated story older than 120 days is dropped, so a draft is about something current.
- A URL is skipped for 7 days, not forever. After a week the same strong story can be drafted
  again with a new opening line.

### 24.3 The video (`video.ts`)

- The old video was one still frame of text per scene. It now renders a clip per scene: a drawn
  backdrop (brand glow, dot grid, rings, diagonal sweep) that moves between scenes, a slow push-in
  on one scene and a slow pan on the next, and a 0.4 s crossfade between them.
- Captions are word-by-word: each word fills with the brand colour as it is spoken (`\k` in the ASS
  track). The hook sits in the top third, beats sit centred, a scene counter reads `3/7`, a progress
  bar runs along the top edge and the last card holds the site address.
- Each model beat is its own scene, so a sentence never crosses a cut, and the address card always
  survives the eight-scene cap.
- Captions are mapped to plain ASCII before rendering. A curly quote or a non-breaking hyphen used
  to draw as an empty box, and two full stops used to appear where beats were joined.
- A rendered 7-scene video is 18 s and about 1.5 MB. The render takes about 30 s on this machine.
- Photos are opt-in (`SOCIAL_BROLL=on`). `broll.ts` searches Openverse for CC0 and public-domain
  images, which needs no key or account. It is off by default because the public-domain pool
  returned off-topic pictures for real brand queries; the drawn backdrop is used instead.

### 24.4 Refused claims no longer make every post generic

- One unsupported claim used to replace all eight channels and the video script with the same
  conservative copy. That is what made posts read as a headline plus a credit.
- The writer now keeps its specific copy: only the sentences that carry a refused claim are cut
  (`withoutRefusedSentences`), and a channel that loses too much falls back on its own.
- The claim check also accepts a claim whose own words are 80% present in the sources, so a clumsy
  citation does not reject a fully grounded sentence.
- Verified on the live model: a story produced eight platform-native posts, each with its own
  opening line, the brand line and the address, with no refusal.

### 24.5 Angles, hook types and cut types

- The writer now picks one **angle** from a fixed menu in `playbook.ts` and returns its id. The
  menu carries the measured lift for each angle, so a weak angle is not chosen blindly:
  behind-the-scenes 1.20, first-person story 1.18, listicle 1.09, lessons 1.03, contrarian 1.00,
  how-to 0.98, teardown 0.97, news-take 0.93, against each account's own median post
  (Postiv, 62,820 LinkedIn posts, 1,340 creators, Jan 2025 - Sep 2026). data-drop and comparison
  are marked as small samples (Postel, 22 and 8 posts), and before-after is marked with the UK
  trade study (Markel, 501 firms). An unknown id is dropped, so a made-up angle is never stored.
- It also picks one **hook type** from a fixed menu: cold-open, stat-interrupt, negative-hook,
  question-interrupt, contrast, named-third-party, movement. Both ids are saved in
  `social_posts.script_json` and printed in the action message.
- Rotation is real, not a rule on paper: the draft reads the angles of the last eight posts on the
  account and tells the writer not to reuse any of them.
- The video now uses **five cut types** in a cycle: a whip slide with a horizontal blur, an xfade
  `zoomin` punch, a white flash (`fadewhite`, 0.12 s), a dissolve, and a `smoothup` wipe. The hook
  holds 2.6 s, middle beats 2.2 s, the address card 2.7 s, which matches the pacing studies.
  The opening frame flashes from white and the hook type snaps in at 118% and settles.
- Captions now stop before a cut starts and resume after it lands, so two lines are never on
  screen together. Before this, a frame in the middle of a whip showed both lines mixed.
- The progress bar moved to the bottom edge, clear of the platform UI at the top.
- Verified: a real story drafted as `data-drop` + `stat-interrupt`, and the 17 s video rendered
  with eight scenes and seven cuts. Frames show the flash, the whip blur, the punch and the cards.

## 25. Video studio: make a video, or let it happen

### 25.1 One button, one call (`social.ts`)

- `makeVideoForStory(accountId, actor, researchId?)` is the single path to a video. It takes the
  newest story (or the one it is given), drafts the two video channels only (`tiktok`, `youtube`)
  when that story has no video post yet, then renders the TikTok post.
- The manual button and Autopilot both call this function, so the two paths cannot drift.
- The action is `social.video`. It answers with the render message, for example
  "Rendered a 16s vertical video (1418 KB)".

### 25.2 The panel (`Social.tsx`)

- The Social tab opens with a **Video studio** panel above the Brand panel. It shows the newest
  rendered clip in a 9:16 player with the words that are on screen, a download link, and an honest
  empty state when no clip exists yet.
- **Make a video** runs `social.video` and shows "Making the video…" while it renders.
- **Make videos automatically** is a stored switch (`autopilot_settings.auto_video`, added by the
  boot migration). With it on, an Autopilot run also makes one video for the newest story. It only
  uses a story from the last three days that has no video yet, so a run cannot re-render the same
  clip, and the run message says which case happened.
- The action route now passes `autoVideo` through, and `autopilot.save` writes it. Before this the
  switch read back as off because the route dropped the field.
- The player source carries `#t=0.8`, so the still frame a player shows before play is the hook,
  not the empty first frame. The opening white flash was removed for the same reason: it left the
  player showing a blank frame.
- Verified through the real UI on the preview host: the switch reads back on from the database,
  the button shows "Making the video…", and the render writes a fresh MP4. The preview needs
  `ALLOWED_ORIGINS` set to the preview hostname, or every save answers 403 by design.
