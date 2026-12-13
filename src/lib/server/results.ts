import { one } from "./db";
import { readYouTubeResults } from "./social";

/**
 * Live results for each connected social account.
 *
 * Every number here comes from the platform's own API at read time. Nothing is stored,
 * cached or estimated. When a platform refuses the read, the entry says so and carries no
 * numbers: a missing value must never look like a zero.
 */

const GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v25.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;
const LINKEDIN_VERSION = process.env.LINKEDIN_VERSION || "202506";
const POST_LIMIT = 10;

export type ResultPlatform = "facebook" | "instagram" | "linkedin" | "x" | "youtube";

export type ResultMetric = { label: string; value: number };

export type ResultPost = {
  id: string;
  text: string;
  createdAt: string;
  url: string;
  likes: number;
  comments: number;
  shares?: number;
  views?: number;
};

export type PlatformResult = {
  platform: ResultPlatform;
  label: string;
  ok: boolean;
  account?: string;
  error?: string;
  metrics?: ResultMetric[];
  posts?: ResultPost[];
  note?: string;
};

export type ResultsReply = {
  results: PlatformResult[];
  fetchedAt: string;
};

type AccountRow = {
  platform: string;
  handle: string;
  external_id: string;
  access_token: string;
  refresh_token: string;
  client_id: string;
  client_secret: string;
  expires_at: string | null;
  status: string;
};

type JsonReply =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; error: string };

function accountFor(accountId: string, platform: ResultPlatform): AccountRow | undefined {
  return one<AccountRow>(
    `SELECT platform, handle, external_id, access_token, refresh_token, client_id, client_secret,
            expires_at, status
     FROM social_accounts WHERE account_id = ? AND platform = ?`,
    [accountId, platform],
  );
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asText(value: unknown, max = 400): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** The platform's own error sentence, when it sends one. */
function providerMessage(payload: unknown): string {
  const body = record(payload);
  const nested = record(body.error);
  const candidates = [
    nested.message,
    body.message,
    body.detail,
    body.title,
    body.error_description,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim().slice(0, 240);
  }
  return "";
}

async function getJson(url: string, init?: RequestInit): Promise<JsonReply> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
    const payload = (await response.json().catch(() => ({}))) as unknown;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: providerMessage(payload) || `The platform refused the read (HTTP ${response.status}).`,
      };
    }
    return { ok: true, data: record(payload) };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "Network error.",
    };
  }
}

function ready(
  platform: ResultPlatform,
  label: string,
  row: AccountRow | undefined,
): { ok: true; row: AccountRow } | { ok: false; result: PlatformResult } {
  if (!row) {
    return {
      ok: false,
      result: { platform, label, ok: false, error: `${label} is not connected for this account.` },
    };
  }
  if (row.status !== "connected") {
    return {
      ok: false,
      result: {
        platform,
        label,
        ok: false,
        account: row.handle,
        error: `This ${label} connection is ${row.status}. Connect it again.`,
      },
    };
  }
  if (!row.access_token) {
    return {
      ok: false,
      result: {
        platform,
        label,
        ok: false,
        account: row.handle,
        error: `${label} has no access token saved. Connect it again.`,
      },
    };
  }
  return { ok: true, row };
}

function graphUrl(pathName: string, params: Record<string, string>, token: string): string {
  const query = new URLSearchParams({ ...params, access_token: token }).toString();
  return `${GRAPH_BASE}/${pathName}?${query}`;
}

async function readFacebook(accountId: string): Promise<PlatformResult> {
  const state = ready("facebook", "Facebook Page", accountFor(accountId, "facebook"));
  if (!state.ok) return state.result;
  const { row } = state;
  const pageId = row.external_id;
  if (!pageId) {
    return {
      platform: "facebook",
      label: "Facebook Page",
      ok: false,
      account: row.handle,
      error: "The Facebook connection has no Page ID saved. Connect it again.",
    };
  }

  const page = await getJson(
    graphUrl(pageId, { fields: "name,fan_count,followers_count" }, row.access_token),
  );
  if (!page.ok) {
    return {
      platform: "facebook",
      label: "Facebook Page",
      ok: false,
      account: row.handle,
      error: `Facebook refused the Page read: ${page.error}`,
    };
  }

  const postsRead = await getJson(
    graphUrl(
      `${pageId}/posts`,
      {
        fields:
          "id,message,created_time,permalink_url,shares,reactions.summary(total_count),comments.summary(total_count)",
        limit: String(POST_LIMIT),
      },
      row.access_token,
    ),
  );
  if (!postsRead.ok) {
    return {
      platform: "facebook",
      label: "Facebook Page",
      ok: false,
      account: asText(page.data.name) || row.handle,
      error: `Facebook refused the post read: ${postsRead.error}`,
    };
  }

  const metrics: ResultMetric[] = [];
  const followers = asNumber(page.data.followers_count) ?? asNumber(page.data.fan_count);
  if (followers !== null) metrics.push({ label: "Followers", value: followers });
  const fans = asNumber(page.data.fan_count);
  if (fans !== null && fans !== followers) metrics.push({ label: "Page likes", value: fans });

  let note = "Numbers reported by the Facebook Graph API for this Page.";
  const insights = await getJson(
    graphUrl(
      `${pageId}/insights`,
      { metric: "page_impressions,page_post_engagements", period: "day" },
      row.access_token,
    ),
  );
  if (insights.ok) {
    for (const entry of list(insights.data.data)) {
      const item = record(entry);
      const values = list(item.values);
      const latest = record(values[values.length - 1]);
      const value = asNumber(latest.value);
      const name = asText(item.name);
      if (value === null || !name) continue;
      metrics.push({
        label: name === "page_impressions" ? "Impressions (last day)" : "Engaged people (last day)",
        value,
      });
    }
  } else {
    note = `Page totals are live. Insights need the read_insights permission: ${insights.error}`;
  }

  const posts: ResultPost[] = list(postsRead.data.data).map((entry) => {
    const item = record(entry);
    const reactions = record(record(item.reactions).summary);
    const comments = record(record(item.comments).summary);
    return {
      id: asText(item.id),
      text: asText(item.message, 280) || "(no text on this post)",
      createdAt: asText(item.created_time),
      url: asText(item.permalink_url),
      likes: asNumber(reactions.total_count) ?? 0,
      comments: asNumber(comments.total_count) ?? 0,
      shares: asNumber(record(item.shares).count) ?? undefined,
    };
  });

  return {
    platform: "facebook",
    label: "Facebook Page",
    ok: true,
    account: asText(page.data.name) || row.handle,
    metrics,
    posts,
    note,
  };
}

async function readInstagram(accountId: string): Promise<PlatformResult> {
  const state = ready("instagram", "Instagram", accountFor(accountId, "instagram"));
  if (!state.ok) return state.result;
  const { row } = state;
  const userId = row.external_id;
  if (!userId) {
    return {
      platform: "instagram",
      label: "Instagram",
      ok: false,
      account: row.handle,
      error: "The Instagram connection has no account ID saved. Connect it again.",
    };
  }

  const profile = await getJson(
    graphUrl(userId, { fields: "username,followers_count,media_count" }, row.access_token),
  );
  if (!profile.ok) {
    return {
      platform: "instagram",
      label: "Instagram",
      ok: false,
      account: row.handle,
      error: `Instagram refused the profile read: ${profile.error}`,
    };
  }

  const media = await getJson(
    graphUrl(
      `${userId}/media`,
      {
        fields: "id,caption,permalink,timestamp,like_count,comments_count",
        limit: String(POST_LIMIT),
      },
      row.access_token,
    ),
  );
  if (!media.ok) {
    return {
      platform: "instagram",
      label: "Instagram",
      ok: false,
      account: asText(profile.data.username) || row.handle,
      error: `Instagram refused the media read: ${media.error}`,
    };
  }

  const metrics: ResultMetric[] = [];
  const followers = asNumber(profile.data.followers_count);
  if (followers !== null) metrics.push({ label: "Followers", value: followers });
  const mediaCount = asNumber(profile.data.media_count);
  if (mediaCount !== null) metrics.push({ label: "Posts", value: mediaCount });

  const posts: ResultPost[] = list(media.data.data).map((entry) => {
    const item = record(entry);
    return {
      id: asText(item.id),
      text: asText(item.caption, 280) || "(no caption on this post)",
      createdAt: asText(item.timestamp),
      url: asText(item.permalink),
      likes: asNumber(item.like_count) ?? 0,
      comments: asNumber(item.comments_count) ?? 0,
    };
  });

  return {
    platform: "instagram",
    label: "Instagram",
    ok: true,
    account: asText(profile.data.username) || row.handle,
    metrics,
    posts,
    note: "Numbers reported by the Instagram Graph API for this account.",
  };
}

async function readLinkedIn(accountId: string): Promise<PlatformResult> {
  const state = ready("linkedin", "LinkedIn Page", accountFor(accountId, "linkedin"));
  if (!state.ok) return state.result;
  const { row } = state;
  const orgId = row.external_id;
  if (!orgId) {
    return {
      platform: "linkedin",
      label: "LinkedIn Page",
      ok: false,
      account: row.handle,
      error: "The LinkedIn connection has no organization ID saved. Connect it again.",
    };
  }

  const query = new URLSearchParams({
    q: "organizationalEntity",
    organizationalEntity: `urn:li:organization:${orgId}`,
  }).toString();
  const reply = await getJson(
    `https://api.linkedin.com/rest/organizationalEntityShareStatistics?${query}`,
    {
      headers: {
        Authorization: `Bearer ${row.access_token}`,
        "LinkedIn-Version": LINKEDIN_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
        Accept: "application/json",
      },
    },
  );
  if (!reply.ok) {
    const needsApproval = reply.status === 403 || reply.status === 426;
    return {
      platform: "linkedin",
      label: "LinkedIn Page",
      ok: false,
      account: row.handle,
      error: needsApproval
        ? `LinkedIn refused the read: ${reply.error}. Page statistics need the Community Management API approved for your app.`
        : `LinkedIn refused the read: ${reply.error}`,
    };
  }

  const first = record(list(reply.data.elements)[0]);
  const totals = record(first.totalShareStatistics);
  const labels: { key: string; label: string }[] = [
    { key: "impressionCount", label: "Impressions" },
    { key: "uniqueImpressionsCount", label: "Unique impressions" },
    { key: "engagement", label: "Engagement" },
    { key: "shareCount", label: "Shares" },
    { key: "clickCount", label: "Clicks" },
    { key: "likeCount", label: "Likes" },
    { key: "commentCount", label: "Comments" },
  ];
  const metrics: ResultMetric[] = [];
  for (const { key, label } of labels) {
    const value = asNumber(totals[key]);
    if (value !== null) metrics.push({ label, value });
  }

  return {
    platform: "linkedin",
    label: "LinkedIn Page",
    ok: true,
    account: row.handle,
    metrics,
    note: "LinkedIn reports Page totals, not one row per post. Time range follows LinkedIn's default.",
  };
}

async function readX(accountId: string): Promise<PlatformResult> {
  const state = ready("x", "X", accountFor(accountId, "x"));
  if (!state.ok) return state.result;
  const { row } = state;

  const me = await getJson(
    "https://api.x.com/2/users/me?user.fields=public_metrics",
    { headers: { Authorization: `Bearer ${row.access_token}`, Accept: "application/json" } },
  );
  if (!me.ok) {
    return {
      platform: "x",
      label: "X",
      ok: false,
      account: row.handle,
      error: `X refused the profile read: ${me.error}${
        me.status === 403 ? " X reads need a paid API plan." : ""
      }`,
    };
  }

  const user = record(me.data.data);
  const userId = asText(user.id);
  if (!userId) {
    return {
      platform: "x",
      label: "X",
      ok: false,
      account: row.handle,
      error: "X did not return a user ID for this token.",
    };
  }

  const tweets = await getJson(
    `https://api.x.com/2/users/${encodeURIComponent(userId)}/tweets?max_results=${POST_LIMIT}&exclude=retweets,replies&tweet.fields=public_metrics,created_at`,
    { headers: { Authorization: `Bearer ${row.access_token}`, Accept: "application/json" } },
  );
  if (!tweets.ok) {
    return {
      platform: "x",
      label: "X",
      ok: false,
      account: asText(user.username) || row.handle,
      error: `X refused the post read: ${tweets.error}${
        tweets.status === 403 ? " X reads need a paid API plan." : ""
      }`,
    };
  }

  const publicMetrics = record(user.public_metrics);
  const metrics: ResultMetric[] = [];
  const followers = asNumber(publicMetrics.followers_count);
  if (followers !== null) metrics.push({ label: "Followers", value: followers });
  const following = asNumber(publicMetrics.following_count);
  if (following !== null) metrics.push({ label: "Following", value: following });
  const tweetCount = asNumber(publicMetrics.tweet_count);
  if (tweetCount !== null) metrics.push({ label: "Posts", value: tweetCount });

  const posts: ResultPost[] = list(tweets.data.data).map((entry) => {
    const item = record(entry);
    const stats = record(item.public_metrics);
    const id = asText(item.id);
    const shares =
      (asNumber(stats.retweet_count) ?? 0) + (asNumber(stats.quote_count) ?? 0);
    return {
      id,
      text: asText(item.text, 280) || "(no text on this post)",
      createdAt: asText(item.created_at),
      url: id ? `https://x.com/i/web/status/${id}` : "",
      likes: asNumber(stats.like_count) ?? 0,
      comments: asNumber(stats.reply_count) ?? 0,
      shares,
      views: asNumber(stats.impression_count) ?? undefined,
    };
  });

  return {
    platform: "x",
    label: "X",
    ok: true,
    account: asText(user.username) || row.handle,
    metrics,
    posts,
    note: "Numbers reported by the X API for this account's recent posts.",
  };
}

async function readYouTube(accountId: string): Promise<PlatformResult> {
  const connection = accountFor(accountId, "youtube");
  if (!connection) {
    return {
      platform: "youtube",
      label: "YouTube",
      ok: false,
      error: "YouTube is not connected for this account.",
    };
  }
  if (connection.status !== "connected") {
    return {
      platform: "youtube",
      label: "YouTube",
      ok: false,
      account: connection.handle,
      error: `This YouTube connection is ${connection.status}. Connect it again.`,
    };
  }

  const read = await readYouTubeResults(accountId, POST_LIMIT);
  if (!read.ok) {
    return {
      platform: "youtube",
      label: "YouTube",
      ok: false,
      account: connection.handle,
      error: read.error,
    };
  }

  const posts: ResultPost[] = read.videos.map((video) => ({
    id: video.id,
    text: video.title || "(untitled video)",
    createdAt: video.publishedAt,
    url: video.url,
    likes: video.likes,
    comments: video.comments,
    views: video.views,
  }));

  // Totals are sums of the rows shown, so they are labelled that way.
  const metrics: ResultMetric[] = [{ label: "Videos read", value: posts.length }];
  if (posts.length > 0) {
    metrics.push({ label: "Views (these videos)", value: posts.reduce((sum, post) => sum + (post.views ?? 0), 0) });
    metrics.push({ label: "Likes (these videos)", value: posts.reduce((sum, post) => sum + post.likes, 0) });
    metrics.push({
      label: "Comments (these videos)",
      value: posts.reduce((sum, post) => sum + post.comments, 0),
    });
  }

  return {
    platform: "youtube",
    label: "YouTube",
    ok: true,
    account: read.channel || connection.handle,
    metrics,
    posts,
    note: "Numbers reported by the YouTube Data API. Totals add up the videos listed below.",
  };
}

export async function readAllResults(accountId: string): Promise<ResultsReply> {
  const [facebook, instagram, linkedin, x, youtube] = await Promise.all([
    readFacebook(accountId),
    readInstagram(accountId),
    readLinkedIn(accountId),
    readX(accountId),
    readYouTube(accountId),
  ]);
  return {
    results: [facebook, instagram, linkedin, x, youtube],
    fetchedAt: new Date().toISOString(),
  };
}
