/**
 * What this app knows about marketing in 2026.
 *
 * Every line here comes from published research, not from taste. The sources are named so the
 * rules can be checked and updated:
 * - Buffer, "State of social media engagement 2026" (45M posts): format by platform.
 * - Metricool 2026 studies: reach by format, Reels reach down, single images down, YouTube up.
 * - Sprout Social 2026 Pulse surveys: what people want from brand accounts and what they dislike.
 * - Hootsuite 2026 short-form guide: length ranges and hook timing.
 * - Creator practice: Simon Squibb (three hooks, broad opening), Alex Hormozi (hook, hammer,
 *   example), Codie Sanchez (2-second hook, burned captions, works with sound off), Dave Gerhardt
 *   (first five words), Katelyn Bourgoin (state the thing, do not tease).
 *
 * The text below is written as instructions for the writer, so it can go straight into a prompt.
 */

export const PLAYBOOK = {
  /** How distribution and reader expectations changed, so a post is written for today. */
  evolution: [
    "2015-2018: follower count decided reach. Brands posted for their own list.",
    "2019-2022: the feed ranked by interest, and short vertical video got most of the reach.",
    "2023-2025: audiences learned to spot ads and AI filler. Trust moved to named people, real screens and numbers.",
    "2026: distribution is interest-based, so the first two seconds decide reach, not the follower count. Video wins reach; carousels win depth. Educational posts about how to actually use the product are the top request from readers. Unlabelled AI content is the number one thing people want brands to stop.",
  ],

  /** What readers want, in the order the surveys rank it. */
  readers: [
    "Educational content about the product or service: first choice for every age group.",
    "Community and behind-the-scenes posts: next.",
    "Straight selling: last. Corporate and salesy posts are the top two turn-offs.",
    "People trust a named person or a real user more than a brand voice.",
  ],

  /** Hooks, from the accounts that grew fastest and what they say they do. */
  hooks: [
    "The hook is the first line on screen and in the caption, and it must land in one to two seconds.",
    "State the fact. Do not tease it, do not ask a question the reader cannot answer, do not hold the payoff for the end.",
    "Open broad, then get specific. Simon Squibb's team found that 'do you want to start a business?' made viewers scroll because 'business' felt not-for-me; 'what's your dream?' did not.",
    "Use an odd, checkable number (17 years, 146 times, $5 million). Round numbers read like marketing.",
    "Name the third party (the agency, the fund, the company, the study). Never 'a client of mine'.",
    "Contrarian or friction openers work when they are true: 'Measurement kills marketing.'",
    "Never open with: Exciting news, In today's world, Big news, Don't miss, Here is what you need to know.",
    "Banned filler words: unlock, leverage, elevate, supercharge, game-changer, revolutionise, dive into, delve, landscape, seamless, robust, empower.",
  ],

  /** Shape of a post, from Alex Hormozi and Codie Sanchez. */
  structure: [
    "Hook, then the proof, then what it means for the reader, then one ask.",
    "Hormozi's shape: question, one hard claim, a real example, one explanation. No second idea.",
    "Codie Sanchez's written spec for a short: hook in two seconds, burned-in captions, under 60 seconds, understandable with the sound off.",
    "Every post must survive three checks: is it true from the source, is it specific, would a busy owner stop for it.",
  ],

  /** Format facts that change how a post is written. */
  formats: [
    "Carousels hold the most engagement per reader on LinkedIn and Instagram; use them for steps and lists.",
    "Short vertical video wins reach: 20-35 s on TikTok, 15-45 s on Reels, 15-60 s on Shorts.",
    "Open on a real scene or a real screen, not a logo or a product hero shot.",
    "End with a short recap, not a soft 'let me know below'.",
    "Sound-off is the default: put the important words on screen.",
    "A question in the post raises comments; use one real question, not engagement bait.",
    "Single images are losing reach. Pair text with a card or a video.",
  ],

  /** How a good content system works, so the writing aims at reuse and not one-off posts. */
  system: [
    "One story becomes many assets: a carousel, a short, a text post, a pin.",
    "Re-run what worked with a new opening line instead of inventing a new topic.",
    "The most-asked reader question is the next hook.",
  ],
} as const;

/**
 * Named post angles, with the lift each one showed against the same account's usual post.
 * Source: Postiv, 62,820 LinkedIn posts by 1,340 creators (Jan 2025 - Sep 2026), measured as lift
 * on each creator's own median. Link: https://postiv.ai/blog/linkedin-post-study-2026
 * Where a lift is not from that study, the entry says so.
 */
export const ANGLES = [
  {
    id: "behind-the-scenes",
    lift: 1.2,
    formula: "Show the step customers never see, and why it matters to them.",
    best: "Highest lift measured on LinkedIn. Works when the step shows a standard the buyer can judge.",
  },
  {
    id: "first-person-story",
    lift: 1.18,
    formula: "What went wrong, what it cost, what I changed.",
    best: "Second highest. Needs one concrete detail and a real cost, or it reads as a humblebrag.",
  },
  {
    id: "listicle",
    lift: 1.09,
    formula: "N things that do X, each with one line of proof.",
    best: "Third highest. Never pad the number to look round.",
  },
  {
    id: "lessons",
    lift: 1.03,
    formula: "Three lessons taken from one real number.",
    best: "Steady. Needs the number that taught the lesson.",
  },
  {
    id: "contrarian",
    lift: 1.0,
    formula: "The common belief is wrong. Here is the evidence, in this post.",
    best: "No lift and no damage. Fails when the opinion is one everyone already agrees with.",
  },
  {
    id: "how-to",
    lift: 0.98,
    formula: "Outcome in N steps, with the exact artifact the reader can copy.",
    best: "Most common post type. Fails with no artifact and no credential.",
  },
  {
    id: "teardown",
    lift: 0.97,
    formula: "[Company] had [problem]. They made three moves. Result: [number].",
    best: "Shows the mechanism, not just the win. Needs permission and a real number.",
  },
  {
    id: "data-drop",
    lift: 0,
    formula: "One first-party number, and the decision it implies for the reader.",
    best: "Median 9.8x reach in a 22-post sample (Postel), so treat it as promising, not proven. Needs a source.",
  },
  {
    id: "comparison",
    lift: 0,
    formula: "A vs B, plainly, including the case where the loser wins.",
    best: "9.8x follower reach in an 8-post sample (Postel). Works when the reader is already choosing.",
  },
  {
    id: "mistake-list",
    lift: 0,
    formula: "N mistakes this audience makes, with the exact fix on the same line.",
    best: "Strong for small businesses. Use real mistakes, never invented ones.",
  },
  {
    id: "before-after",
    lift: 0,
    formula: "Before: [state A]. After: [state B]. What changed: 1, 2, 3.",
    best: "34% of UK trade posts and one of their three best formats (Markel, 501 firms). Keep both frames identical.",
  },
  {
    id: "news-take",
    lift: 0.93,
    formula: "[News] dropped. Here is the angle nobody takes, and who it hurts.",
    best: "Works only within 24 hours, with an original read. A recap is the worst version.",
  },
  {
    id: "price-breakdown",
    lift: 0,
    formula: "Exactly what this costs: line items, and the one nobody budgets for.",
    best: "Strong for owners. Needs real line items, not a rounded guess.",
  },
] as const;

/**
 * Verbal pattern interrupts: the first line that breaks the pattern the viewer expects.
 * Source: creator practice plus the pattern-interrupt guides in the file header. The strongest
 * openers use two channels at once, and every one must reach the payoff within a few seconds.
 */
export const HOOK_TYPES = [
  { id: "cold-open", how: "Start mid-action, with no greeting and no setup. Cut the first sentence in half." },
  { id: "stat-interrupt", how: "Open on one big, specific, checkable number, then prove it at once." },
  { id: "negative-hook", how: "Say what not to do, or what is wrong. The feed expects a claim, so this reads as a break." },
  { id: "question-interrupt", how: "Ask the question the reader has already asked in private. Never a question they cannot answer." },
  { id: "contrast", how: "Put two facts side by side that should not both be true." },
  { id: "named-third-party", how: "Start with a named company, fund or study. It carries the credibility, never 'a client of mine'." },
  { id: "movement", how: "Start with the result moving, then explain. The viewer sees the change before the claim." },
] as const;

/** The angle menu, short enough to send on every draft. */
export function angleMenu(): string {
  return [
    "ANGLE MENU. Pick exactly one angle that fits this story and return its id as angle:",
    ...ANGLES.map((angle) => `- ${angle.id}: ${angle.formula}`),
    "For a small-business audience the strongest are behind-the-scenes, before-after, mistake-list and price-breakdown. Contrarian and prediction need authority the account has not built yet.",
    "Never force an angle: if the story has no number, do not invent one for a data-drop.",
  ].join("\n");
}

/** The verbal hook menu for the first line. */
export function hookMenu(): string {
  return [
    "HOOK MENU. Pick exactly one pattern interrupt for the first line and return its id as hookType:",
    ...HOOK_TYPES.map((hook) => `- ${hook.id}: ${hook.how}`),
    "The hook must reach the payoff within three seconds. A hook that only teases gets a scroll.",
  ].join("\n");
}

/** Compact prompt block. Short enough to send on every draft. */
export function playbookBrief(): string {
  return [
    "MARKETING PLAYBOOK (2026). Follow it; it is the current state of the field.",
    `Where the field is now: ${PLAYBOOK.evolution[PLAYBOOK.evolution.length - 1]}`,
    `What readers want, in order: ${PLAYBOOK.readers.join(" ")}`,
    `Hooks: ${PLAYBOOK.hooks.slice(0, 8).join(" ")}`,
    `Post shape: ${PLAYBOOK.structure.slice(0, 3).join(" ")}`,
    `Format facts: ${PLAYBOOK.formats.slice(0, 6).join(" ")}`,
  ].join("\n");
}

/** How many angles can run before an account should repeat one. */
export const ANGLE_ROTATION = 8;

/** The whole playbook, for a screen that shows what the writer is told. */
export function playbookSections(): { title: string; lines: readonly string[] }[] {
  return [
    { title: "How marketing changed", lines: PLAYBOOK.evolution },
    { title: "What readers want", lines: PLAYBOOK.readers },
    { title: "How hooks work now", lines: PLAYBOOK.hooks },
    { title: "How a post is built", lines: PLAYBOOK.structure },
    { title: "Formats that work", lines: PLAYBOOK.formats },
    { title: "How the system works", lines: PLAYBOOK.system },
  ];
}
