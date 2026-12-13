import { all, execute, one, transaction } from "./db";
import { newId } from "./crypto";
import { logAudit } from "./guard";
import { runResearch } from "./research";
import {
  composeSocialPosts,
  makeVideoForStory,
  renderSocialVideoAction,
  type ActionOutcome,
} from "./social";
import { renderSocialCarousel } from "./graphics";
import type { SocialPlatform } from "@/lib/types";

const HORIZON_DAYS = 7;
const MIN_LEAD_MINUTES = 20;
const MAX_STORIES_PER_RUN = 2;
const PLATFORMS: SocialPlatform[] = ["x", "facebook", "tiktok", "instagram", "youtube"];

const DEFAULT_SLOTS: { platform: SocialPlatform; weekday: number; hour: number }[] = [
  { platform: "x", weekday: 1, hour: 9 },
  { platform: "x", weekday: 3, hour: 9 },
  { platform: "x", weekday: 5, hour: 9 },
  { platform: "facebook", weekday: 2, hour: 10 },
  { platform: "facebook", weekday: 4, hour: 10 },
  { platform: "tiktok", weekday: 3, hour: 17 },
  { platform: "tiktok", weekday: 6, hour: 17 },
  { platform: "instagram", weekday: 2, hour: 11 },
  { platform: "instagram", weekday: 5, hour: 11 },
  { platform: "youtube", weekday: 5, hour: 15 },
];

/** One in-flight run per account: the ticker and a manual run must not overlap. */
const running = new Set<string>();

export type AutopilotRow = {
  account_id: string;
  enabled: number;
  posts_per_week: number;
  require_approval: number;
  auto_video: number;
  workspace_id: string | null;
  last_run_at: string | null;
  last_result: string | null;
  updated_at: string;
};

export type SlotRow = {
  id: string;
  platform: string;
  weekday: number;
  hour: number;
  enabled: number;
};

export function ensureAutopilot(accountId: string): AutopilotRow {
  const existing = one<AutopilotRow>(
    "SELECT account_id, enabled, posts_per_week, require_approval, auto_video, workspace_id, last_run_at, last_result, updated_at FROM autopilot_settings WHERE account_id = ?",
    [accountId],
  );
  if (existing) return existing;

  const workspace = one<{ id: string }>(
    "SELECT id FROM workspaces WHERE account_id = ? ORDER BY created_at ASC LIMIT 1",
    [accountId],
  );
  const now = new Date().toISOString();
  execute(
    `INSERT INTO autopilot_settings
      (account_id, enabled, posts_per_week, require_approval, auto_video, workspace_id, last_run_at, last_result, updated_at)
     VALUES (?, 0, 3, 1, 0, ?, NULL, NULL, ?)`,
    [accountId, workspace?.id ?? null, now],
  );
  return {
    account_id: accountId,
    enabled: 0,
    posts_per_week: 3,
    require_approval: 1,
    auto_video: 0,
    workspace_id: workspace?.id ?? null,
    last_run_at: null,
    last_result: null,
    updated_at: now,
  };
}

export function slotsFor(accountId: string, onlyEnabled = true): SlotRow[] {
  return all<SlotRow>(
    `SELECT id, platform, weekday, hour, enabled FROM content_slots
     WHERE account_id = ?${onlyEnabled ? " AND enabled = 1" : ""}
     ORDER BY weekday ASC, hour ASC`,
    [accountId],
  );
}

/** Demo accounts hold seeded records, so nothing may publish from them. */
function holdsSampleData(accountId: string): boolean {
  return Boolean(
    one<{ is_sample: number }>("SELECT is_sample FROM accounts WHERE id = ?", [accountId])?.is_sample,
  );
}

/** The brand name Autopilot drafts for. Empty until a site has been analysed. */
function brandName(accountId: string): string | null {
  const row = one<{ name: string }>(
    "SELECT name FROM brand_profiles WHERE account_id = ? AND TRIM(COALESCE(name, '')) <> ''",
    [accountId],
  );
  return row?.name ?? null;
}

function stampRun(accountId: string, result: string): void {
  execute("UPDATE autopilot_settings SET last_run_at = ?, last_result = ? WHERE account_id = ?", [
    new Date().toISOString(),
    result.slice(0, 300),
    accountId,
  ]);
}

export function saveAutopilot(
  accountId: string,
  actor: string,
  input: {
    enabled?: boolean;
    postsPerWeek?: number;
    requireApproval?: boolean;
    workspaceId?: string;
    autoVideo?: boolean;
  },
): ActionOutcome {
  const settings = ensureAutopilot(accountId);

  const enabled = typeof input.enabled === "boolean" ? input.enabled : Boolean(settings.enabled);
  if (enabled && holdsSampleData(accountId)) {
    return {
      ok: false,
      error: "This account still holds sample data. Remove the sample data before Autopilot can run.",
    };
  }
  // A weekly schedule with no brand would write posts about a business we cannot name.
  if (enabled && !brandName(accountId)) {
    return {
      ok: false,
      error: "Analyse your own site in Brand first. Autopilot needs the business it writes for.",
    };
  }
  const postsPerWeek =
    typeof input.postsPerWeek === "number" && Number.isFinite(input.postsPerWeek)
      ? Math.min(21, Math.max(1, Math.round(input.postsPerWeek)))
      : settings.posts_per_week;
  const requireApproval =
    typeof input.requireApproval === "boolean"
      ? input.requireApproval
      : Boolean(settings.require_approval);
  const autoVideo = typeof input.autoVideo === "boolean" ? input.autoVideo : Boolean(settings.auto_video);

  let workspaceId = settings.workspace_id;
  if (input.workspaceId) {
    const workspace = one<{ id: string }>(
      "SELECT id FROM workspaces WHERE id = ? AND account_id = ?",
      [input.workspaceId, accountId],
    );
    if (!workspace) return { ok: false, error: "That workspace is not yours." };
    workspaceId = workspace.id;
  }

  execute(
    `UPDATE autopilot_settings
     SET enabled = ?, posts_per_week = ?, require_approval = ?, auto_video = ?, workspace_id = ?, updated_at = ?
     WHERE account_id = ?`,
    [
      enabled ? 1 : 0,
      postsPerWeek,
      requireApproval ? 1 : 0,
      autoVideo ? 1 : 0,
      workspaceId,
      new Date().toISOString(),
      accountId,
    ],
  );

  let createdSlots = 0;
  if (enabled && slotsFor(accountId).length === 0) {
    const now = new Date().toISOString();
    for (const slot of DEFAULT_SLOTS) {
      execute(
        `INSERT OR IGNORE INTO content_slots (id, account_id, platform, weekday, hour, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)`,
        [newId("slot"), accountId, slot.platform, slot.weekday, slot.hour, now],
      );
      createdSlots += 1;
    }
  }

  logAudit(accountId, null, enabled ? "Autopilot enabled" : "Autopilot paused", actor, "updated", null);

  return {
    ok: true,
    message: enabled
      ? `Autopilot on · ${postsPerWeek} posts a week${
          createdSlots > 0 ? ` · ${createdSlots} default time slots added` : ""
        }`
      : "Autopilot paused",
  };
}

export function addSlot(
  accountId: string,
  actor: string,
  input: { platform: string; weekday: number; hour: number },
): ActionOutcome {
  if (!PLATFORMS.includes(input.platform as SocialPlatform)) {
    return { ok: false, error: "Choose X, Facebook, TikTok, Instagram or YouTube." };
  }
  const weekday = Math.round(input.weekday);
  const hour = Math.round(input.hour);
  if (!Number.isFinite(weekday) || weekday < 1 || weekday > 7) {
    return { ok: false, error: "Choose a day from Monday to Sunday." };
  }
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) {
    return { ok: false, error: "Choose an hour between 0 and 23 (UTC)." };
  }

  const exists = one<{ id: string }>(
    "SELECT id FROM content_slots WHERE account_id = ? AND platform = ? AND weekday = ? AND hour = ?",
    [accountId, input.platform, weekday, hour],
  );
  if (exists) {
    execute("UPDATE content_slots SET enabled = 1 WHERE id = ?", [exists.id]);
    return { ok: true, message: "That slot was already there; it is enabled again." };
  }

  execute(
    `INSERT INTO content_slots (id, account_id, platform, weekday, hour, enabled, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`,
    [newId("slot"), accountId, input.platform, weekday, hour, new Date().toISOString()],
  );
  logAudit(accountId, null, `Added ${input.platform} slot day ${weekday} ${hour}:00 UTC`, actor, "auto", null);
  return { ok: true, message: "Time slot added" };
}

export function removeSlot(accountId: string, actor: string, slotId: string): ActionOutcome {
  const removed = execute("DELETE FROM content_slots WHERE id = ? AND account_id = ?", [
    slotId,
    accountId,
  ]);
  if (removed === 0) return { ok: false, error: "That slot no longer exists." };
  logAudit(accountId, null, "Removed a time slot", actor, "updated", null);
  return { ok: true, message: "Time slot removed" };
}

/** Next UTC date for a weekday (1=Monday) at an hour, at least the lead time away. */
function nextOccurrence(weekday: number, hour: number, from: Date, horizonMs: number): Date | null {
  for (let offset = 0; offset <= HORIZON_DAYS; offset += 1) {
    const candidate = new Date(
      Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + offset, hour, 0, 0, 0),
    );
    if (candidate.getTime() - from.getTime() < MIN_LEAD_MINUTES * 60_000) continue;
    if (candidate.getTime() - from.getTime() > horizonMs) return null;
    const isoDay = candidate.getUTCDay() === 0 ? 7 : candidate.getUTCDay();
    if (isoDay === weekday) return candidate;
  }
  return null;
}

function occupiedTimes(accountId: string, platform: string): Set<string> {
  return new Set(
    all<{ scheduled_at: string }>(
      `SELECT scheduled_at FROM social_posts
       WHERE account_id = ? AND platform = ? AND scheduled_at IS NOT NULL
         AND status IN ('scheduled', 'pending_review')`,
      [accountId, platform],
    ).map((row) => row.scheduled_at),
  );
}

/** Posts already filling this rolling week: queued ahead, plus anything published in the last 7 days. */
function weeklyLoad(accountId: string, now: Date, horizonIso: string): number {
  return (
    one<{ count: number }>(
      `SELECT COUNT(*) AS count FROM social_posts
       WHERE account_id = ? AND (
         (status IN ('scheduled', 'pending_review') AND scheduled_at IS NOT NULL
           AND scheduled_at >= ? AND scheduled_at < ?)
         OR (status = 'posted' AND posted_at IS NOT NULL AND posted_at >= ?)
       )`,
      [accountId, now.toISOString(), horizonIso, new Date(now.getTime() - 7 * 86_400_000).toISOString()],
    )?.count ?? 0
  );
}

export async function runAutopilot(
  accountId: string,
  actor: string,
  options: { force?: boolean } = {},
): Promise<ActionOutcome> {
  if (running.has(accountId)) {
    return { ok: true, message: "Autopilot is already filling the week; nothing was duplicated." };
  }
  running.add(accountId);

  try {
    const settings = ensureAutopilot(accountId);
    if (!settings.enabled && !options.force) return { ok: true, message: "Autopilot is paused." };

    if (holdsSampleData(accountId)) {
      return {
        ok: false,
        error: "Autopilot is off while this account holds sample data. Remove the sample data to continue.",
      };
    }

    // No brand, no posts: a draft must know the business before it claims anything.
    const brand = brandName(accountId);
    if (!brand) {
      return {
        ok: false,
        error: "Autopilot needs your brand. Analyse your own site in Brand first, then switch it on.",
      };
    }

    // Stamp immediately: a crashed or failed run must not trigger the ticker every 20 seconds.
    stampRun(accountId, "Run started");

    const workspace =
      (settings.workspace_id
        ? one<{ id: string; name: string }>(
            "SELECT id, name FROM workspaces WHERE id = ? AND account_id = ?",
            [settings.workspace_id, accountId],
          )
        : undefined) ??
      one<{ id: string; name: string }>(
        "SELECT id, name FROM workspaces WHERE account_id = ? ORDER BY created_at ASC LIMIT 1",
        [accountId],
      );
    if (!workspace) {
      stampRun(accountId, "No workspace available.");
      return { ok: false, error: "Create a workspace before enabling autopilot." };
    }

    const now = new Date();
    const horizonMs = HORIZON_DAYS * 24 * 60 * 60 * 1000;
    const horizonIso = new Date(now.getTime() + horizonMs).toISOString();

    const load = weeklyLoad(accountId, now, horizonIso);
    const deficit = settings.posts_per_week - load;
    if (deficit <= 0) {
      const message = `This week already holds ${load} post${load === 1 ? "" : "s"}.`;
      stampRun(accountId, message);
      return { ok: true, message };
    }

    const slots = slotsFor(accountId);
    if (slots.length === 0) {
      const message = "Add at least one posting time slot before running autopilot.";
      stampRun(accountId, message);
      return { ok: false, error: message };
    }

    // Plan first: which free times exist for each platform right now?
    const freeByPlatform = new Map<SocialPlatform, string[]>();
    for (const platform of PLATFORMS) {
      const occupied = occupiedTimes(accountId, platform);
      const times = [
        ...new Set(
          slots
            .filter((slot) => slot.platform === platform)
            .map((slot) => nextOccurrence(slot.weekday, slot.hour, now, horizonMs))
            .filter((date): date is Date => date !== null)
            .map((date) => date.toISOString()),
        ),
      ]
        .sort()
        .filter((iso) => !occupied.has(iso));
      freeByPlatform.set(platform, times);
    }

    if (PLATFORMS.every((platform) => (freeByPlatform.get(platform)?.length ?? 0) === 0)) {
      const message = "Every time slot in the next 7 days is already taken.";
      stampRun(accountId, message);
      return { ok: false, error: message };
    }

    let research = all<{ id: string }>(
      "SELECT id FROM research_items WHERE account_id = ? AND status = 'new' ORDER BY score DESC LIMIT ?",
      [accountId, MAX_STORIES_PER_RUN],
    );

    if (research.length === 0) {
      const swept = await runResearch(accountId, "Autopilot", workspace.id);
      if (!swept.ok) {
        stampRun(accountId, swept.error);
        return { ok: false, error: swept.error };
      }
      research = all<{ id: string }>(
        "SELECT id FROM research_items WHERE account_id = ? AND status = 'new' ORDER BY score DESC LIMIT ?",
        [accountId, MAX_STORIES_PER_RUN],
      );
    }

    if (research.length === 0) {
      const message = "No fresh story ideas yet. Add a feed or try again later.";
      stampRun(accountId, message);
      return { ok: false, error: message };
    }

    let assigned = 0;
    const problems: string[] = [];
    const mediaProblems: string[] = [];

    for (const idea of research) {
      if (assigned >= deficit) break;

      // Never pay to draft for platforms that can no longer take a post this week.
      const availablePlatforms = PLATFORMS.filter(
        (platform) => (freeByPlatform.get(platform)?.length ?? 0) > 0,
      );
      if (availablePlatforms.length === 0) break;

      const composed = await composeSocialPosts(accountId, "Autopilot", idea.id, workspace.id, {
        platforms: availablePlatforms,
      });
      if (!composed.ok) {
        problems.push(composed.error);
        continue;
      }

      // One draft per platform, so this must never be smaller than the channel count.
      const drafts = all<{ id: string; platform: string }>(
        `SELECT id, platform FROM social_posts
         WHERE account_id = ? AND research_id = ? AND status = 'draft' AND scheduled_at IS NULL
         ORDER BY created_at DESC LIMIT ?`,
        [accountId, idea.id, PLATFORMS.length],
      );

      let assignedForIdea = 0;
      const assignedBefore = assigned;
      const queued: { id: string; platform: string }[] = [];
      try {
        transaction(() => {
          for (const draft of drafts) {
            if (assigned >= deficit) break;
            if (!PLATFORMS.includes(draft.platform as SocialPlatform)) continue;
            const queue = freeByPlatform.get(draft.platform as SocialPlatform);
            const when = queue?.shift();
            if (!when) continue;

            const nextStatus = settings.require_approval ? "pending_review" : "scheduled";
            execute(
              "UPDATE social_posts SET status = ?, scheduled_at = ?, error = NULL, updated_at = ? WHERE id = ?",
              [nextStatus, when, new Date().toISOString(), draft.id],
            );
            assigned += 1;
            assignedForIdea += 1;
            queued.push({ id: draft.id, platform: draft.platform });
          }

          // Never leave orphan drafts behind for platforms we could not place.
          execute(
            "DELETE FROM social_posts WHERE account_id = ? AND research_id = ? AND status = 'draft' AND scheduled_at IS NULL",
            [accountId, idea.id],
          );
        });
      } catch (error) {
        console.warn("Autopilot slot conflict while assigning", error);
        assigned = assignedBefore;
        problems.push("A slot was taken while drafting, so that story was skipped.");
        execute(
          "DELETE FROM social_posts WHERE account_id = ? AND research_id = ? AND status = 'draft' AND scheduled_at IS NULL",
          [accountId, idea.id],
        );
        continue;
      }

      if (assignedForIdea > 0) {
        execute("UPDATE research_items SET status = 'used' WHERE id = ?", [idea.id]);
      }

      // Render the media now, so nobody has to press a button before the slot publishes it.
      for (const item of queued) {
        const media =
          item.platform === "tiktok" || item.platform === "youtube"
            ? await renderSocialVideoAction(accountId, "Autopilot", item.id)
            : renderSocialCarousel(accountId, "Autopilot", item.id);
        if (!media.ok) {
          // Say it on the run and on the post: the slot would otherwise fail with nobody watching.
          mediaProblems.push(`${item.platform}: ${media.error}`);
          execute("UPDATE social_posts SET error = ?, updated_at = ? WHERE id = ?", [
            `Media not rendered: ${media.error}`.slice(0, 400),
            new Date().toISOString(),
            item.id,
          ]);
        }
      }
    }

    if (assigned === 0) {
      const message = problems[0] ?? "Autopilot could not place a post in any free slot.";
      stampRun(accountId, message);
      return { ok: false, error: message };
    }

    // One video for the newest story, when the owner asked for it. Only a story with no video yet
    // and no older than three days is used, so a run cannot re-render the same clip every time.
    let videoNote = "";
    if (settings.auto_video) {
      const newest = one<{ id: string; created_at: string; media: string | null }>(
        `SELECT r.id, r.created_at,
           (SELECT p.media_path FROM social_posts p
             WHERE p.research_id = r.id AND p.media_path IS NOT NULL LIMIT 1) AS media
         FROM research_items r WHERE r.account_id = ? ORDER BY r.created_at DESC LIMIT 1`,
        [accountId],
      );
      const fresh = newest && Date.now() - Date.parse(newest.created_at) < 3 * 24 * 60 * 60 * 1000;
      if (newest && fresh && !newest.media) {
        const video = await makeVideoForStory(accountId, "Autopilot", newest.id);
        videoNote = video.ok ? ` · video: ${video.message}` : ` · video failed: ${video.error}`;
      } else if (newest && newest.media) {
        videoNote = " · video already made for the newest story";
      }
    }

    const message = `Queued ${assigned} post${assigned === 1 ? "" : "s"} for ${workspace.name}${
      settings.require_approval ? " · awaiting your approval" : ""
    }${
      mediaProblems.length > 0
        ? ` · ${mediaProblems.length} media render${mediaProblems.length === 1 ? "" : "s"} failed (${mediaProblems[0]})`
        : ""
    }${videoNote}`;
    stampRun(accountId, message);
    logAudit(accountId, workspace.id, message, actor || "Autopilot", "auto", null);
    return { ok: true, message };
  } finally {
    running.delete(accountId);
  }
}

export function approvePost(accountId: string, actor: string, postId: string): ActionOutcome {
  const post = one<{ id: string; status: string; scheduled_at: string | null; workspace_id: string }>(
    "SELECT id, status, scheduled_at, workspace_id FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, accountId],
  );
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status !== "pending_review") {
    return { ok: false, error: "That post is not waiting for approval." };
  }

  const scheduled = post.scheduled_at ?? new Date().toISOString();
  const when = Date.parse(scheduled) < Date.now() ? new Date().toISOString() : scheduled;
  execute(
    "UPDATE social_posts SET status = 'scheduled', scheduled_at = ?, error = NULL, updated_at = ? WHERE id = ?",
    [when, new Date().toISOString(), post.id],
  );
  logAudit(accountId, post.workspace_id, "Approved an autopilot post", actor, "approved", post.id);
  return { ok: true, message: "Approved · it will publish at its slot" };
}

export function approveAllPending(accountId: string, actor: string): ActionOutcome {
  const pending = all<{ id: string; scheduled_at: string | null }>(
    "SELECT id, scheduled_at FROM social_posts WHERE account_id = ? AND status = 'pending_review'",
    [accountId],
  );
  if (pending.length === 0) return { ok: true, message: "Nothing is waiting for approval." };

  const now = new Date();
  for (const post of pending) {
    const scheduled = post.scheduled_at ?? now.toISOString();
    const when = Date.parse(scheduled) < now.getTime() ? now.toISOString() : scheduled;
    execute(
      "UPDATE social_posts SET status = 'scheduled', scheduled_at = ?, error = NULL, updated_at = ? WHERE id = ?",
      [when, now.toISOString(), post.id],
    );
  }
  logAudit(accountId, null, `Approved ${pending.length} autopilot posts`, actor, "approved", null);
  return { ok: true, message: `Approved ${pending.length} post${pending.length === 1 ? "" : "s"}` };
}

export function discardPost(accountId: string, actor: string, postId: string): ActionOutcome {
  const post = one<{ id: string; status: string; workspace_id: string }>(
    "SELECT id, status, workspace_id FROM social_posts WHERE id = ? AND account_id = ?",
    [postId, accountId],
  );
  if (!post) return { ok: false, error: "Post not found." };
  if (post.status === "posted") return { ok: false, error: "Published posts cannot be discarded." };
  execute("DELETE FROM social_posts WHERE id = ?", [post.id]);
  logAudit(accountId, post.workspace_id, "Discarded a social draft", actor, "updated", post.id);
  return { ok: true, message: "Discarded" };
}

export async function runAutopilotIfDue(): Promise<void> {
  const due = all<{ account_id: string; last_run_at: string | null }>(
    "SELECT account_id, last_run_at FROM autopilot_settings WHERE enabled = 1",
  );
  const cutoff = Date.now() - 4 * 60 * 60 * 1000;
  for (const row of due) {
    if (running.has(row.account_id)) continue;
    if (row.last_run_at && Date.parse(row.last_run_at) > cutoff) continue;
    try {
      await runAutopilot(row.account_id, "Autopilot");
    } catch (error) {
      console.error("Autopilot run failed", row.account_id, error);
    }
  }
}
