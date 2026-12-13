import { one } from "./db";
import { logAudit } from "./guard";

/**
 * Live unified inbox.
 *
 * Every item comes from a platform API at read time. Nothing is stored, nothing is estimated.
 * A platform that cannot be read says why: no connection, a missing permission, or the exact
 * message the platform returned.
 */

export type InboxPlatform = "x" | "facebook" | "instagram" | "linkedin";

export type InboxItemKind = "comment" | "dm";

export type InboxItem = {
  id: string;
  kind: InboxItemKind;
  author: string;
  text: string;
  createdAt: string;
  url?: string;
  /** Present on a reply inside a thread. */
  replyTo?: string;
  /** Only for direct messages: the person the page replies to. */
  recipientId?: string;
};

export type InboxState = "ok" | "not_connected" | "needs_permission" | "error";

export type InboxSource = {
  platform: InboxPlatform;
  label: string;
  state: InboxState;
  reason?: string;
  items: InboxItem[];
  messages: InboxItem[];
  messageState: InboxState;
  messageReason?: string;
};

export type InboxPayload = {
  ok: true;
  sources: InboxSource[];
  fetchedAt: string;
};

export type InboxReplyInput = {
  type: "reply" | "dm.reply";
  platform: string;
  itemId: string;
  text: string;
  kind?: string;
  conversationId?: string;
  recipientId?: string;
};

export type InboxOutcome = { ok: true; message: string } | { ok: false; error: string };

const GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v25.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
const TIMEOUT = 20_000;

const LABELS: Record<InboxPlatform, string> = {
  x: "X",
  facebook: "Facebook Page",
  instagram: "Instagram",
  linkedin: "LinkedIn Page",
};

const X_HEADERS = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/json",
});

const LINKEDIN_HEADERS = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/json",
  "LinkedIn-Version": "202501",
  "X-Restli-Protocol-Version": "2.0.0",
});

type ConnectionRow = {
  platform: string;
  handle: string;
  external_id: string;
  access_token: string;
  status: string;
};

function connection(accountId: string, platform: InboxPlatform): ConnectionRow | undefined {
  return one<ConnectionRow>(
    `SELECT platform, handle, external_id, access_token, status
     FROM social_accounts WHERE account_id = ? AND platform = ?`,
    [accountId, platform],
  );
}

/* ---------------------------------- parsing --------------------------------- */

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function iso(value: unknown): string {
  const raw = str(value);
  if (!raw) return "";
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function epochIso(value: unknown): string {
  const millis = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(millis) || millis <= 0) return "";
  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/* ---------------------------------- requests -------------------------------- */

type FetchResult = { ok: true; data: unknown } | { ok: false; status: number; error: string };

function errorText(payload: unknown, status: number): string {
  const record = asRecord(payload);
  const graph = asRecord(record.error);
  const message =
    str(graph.message) ||
    str(record.message) ||
    str(record.detail) ||
    str(record.error_description) ||
    str(record.title);
  return message ? message.slice(0, 240) : `The platform returned HTTP ${status}.`;
}

async function requestJson(url: string, init?: RequestInit): Promise<FetchResult> {
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    });
    const payload: unknown = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { ok: false, status: response.status, error: errorText(payload, response.status) };
    }
    return { ok: true, data: payload };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "network error",
    };
  }
}

/** A missing scope comes back as a permission message, not as an empty list. */
function stateFor(message: string): InboxState {
  return /permission|\(#10\)|\(#200\)|scope|not authorized|access token|oauth|review/i.test(message)
    ? "needs_permission"
    : "error";
}

function graphGet(path: string, params: Record<string, string>): Promise<FetchResult> {
  const query = new URLSearchParams(params).toString();
  return requestJson(`${GRAPH}/${path}${query ? `?${query}` : ""}`);
}

async function graphPost(path: string, params: Record<string, string>): Promise<FetchResult> {
  return requestJson(`${GRAPH}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
  });
}

/* ---------------------------------- X --------------------------------------- */

async function readX(accountId: string): Promise<InboxSource> {
  const base = { platform: "x" as const, label: LABELS.x };
  const conn = connection(accountId, "x");
  if (!conn?.access_token) {
    return {
      ...base,
      state: "not_connected",
      reason: "X is not connected. Add a token in Social → Channels.",
      items: [],
      messages: [],
      messageState: "not_connected",
      messageReason: "X direct messages are not read by this app.",
    };
  }

  const me = await requestJson("https://api.x.com/2/users/me", {
    headers: X_HEADERS(conn.access_token),
  });
  if (!me.ok) {
    return {
      ...base,
      state: stateFor(me.error),
      reason: `X rejected the account read: ${me.error}`,
      items: [],
      messages: [],
      messageState: "error",
      messageReason: "X direct messages are not read by this app.",
    };
  }

  const id = str(asRecord(asRecord(me.data).data).id);
  if (!id) {
    return {
      ...base,
      state: "error",
      reason: "X returned no user id for this token.",
      items: [],
      messages: [],
      messageState: "error",
      messageReason: "X direct messages are not read by this app.",
    };
  }

  const mentions = await requestJson(
    `https://api.x.com/2/users/${encodeURIComponent(id)}/mentions` +
      "?max_results=10&tweet.fields=created_at,author_id,conversation_id" +
      "&expansions=author_id&user.fields=name,username",
    { headers: X_HEADERS(conn.access_token) },
  );
  if (!mentions.ok) {
    return {
      ...base,
      state: stateFor(mentions.error),
      reason: `X rejected the mention read: ${mentions.error}`,
      items: [],
      messages: [],
      messageState: "error",
      messageReason: "X direct messages are not read by this app.",
    };
  }

  const payload = asRecord(mentions.data);
  const users = new Map<string, { name: string; username: string }>();
  for (const entry of asArray(asRecord(payload.includes).users)) {
    const user = asRecord(entry);
    users.set(str(user.id), { name: str(user.name), username: str(user.username) });
  }

  const items: InboxItem[] = [];
  for (const entry of asArray(payload.data)) {
    const tweet = asRecord(entry);
    const tweetId = str(tweet.id);
    if (!tweetId) continue;
    const authorId = str(tweet.author_id);
    const user = users.get(authorId);
    const author = user?.name || user?.username || "X user";
    items.push({
      id: tweetId,
      kind: "comment",
      author: user?.username ? `${author} (@${user.username})` : author,
      text: str(tweet.text),
      createdAt: iso(tweet.created_at),
      url: `https://x.com/i/web/status/${tweetId}`,
    });
  }

  return {
    ...base,
    state: "ok",
    items,
    messages: [],
    messageState: "error",
    messageReason: "X direct messages are not read by this app.",
  };
}

/* -------------------------------- Facebook ---------------------------------- */

type ParsedComment = {
  id: string;
  text: string;
  author: string;
  createdAt: string;
  replies: ParsedComment[];
};

function parseGraphComments(edge: unknown): ParsedComment[] {
  const list: ParsedComment[] = [];
  for (const entry of asArray(asRecord(edge).data)) {
    const comment = asRecord(entry);
    const id = str(comment.id);
    if (!id) continue;
    const text = str(comment.message);
    const from = asRecord(comment.from);
    const author = str(from.name) || "Facebook user";
    const replies = parseGraphComments(comment.comments);
    // A photo or sticker comment has no text. Skip the empty parent but keep any real replies,
    // so a reply is never lost because the comment it sits under is an image.
    if (!text.trim()) {
      list.push(...replies);
      continue;
    }
    list.push({ id, text, author, createdAt: iso(comment.created_time), replies });
  }
  return list;
}

function flattenComments(
  comments: ParsedComment[],
  postUrl: string | undefined,
  parentId?: string,
): InboxItem[] {
  const items: InboxItem[] = [];
  for (const comment of comments) {
    items.push({
      id: comment.id,
      kind: "comment",
      author: comment.author,
      text: comment.text,
      createdAt: comment.createdAt,
      ...(postUrl ? { url: postUrl } : {}),
      ...(parentId ? { replyTo: parentId } : {}),
    });
    items.push(...flattenComments(comment.replies, postUrl, comment.id));
  }
  return items;
}

async function readFacebook(accountId: string): Promise<InboxSource> {
  const base = { platform: "facebook" as const, label: LABELS.facebook };
  const conn = connection(accountId, "facebook");
  if (!conn?.access_token || !conn.external_id) {
    return {
      ...base,
      state: "not_connected",
      reason: "The Facebook Page is not connected. Add a Page token in Social → Channels.",
      items: [],
      messages: [],
      messageState: "not_connected",
      messageReason: "Messenger is read only when the Page is connected.",
    };
  }

  const pageId = conn.external_id;
  const posts = await graphGet(`${encodeURIComponent(pageId)}/posts`, {
    fields:
      "id,message,created_time,permalink_url," +
      "comments.limit(25){id,message,from,created_time,comments.limit(5){id,message,from,created_time}}",
    limit: "10",
    access_token: conn.access_token,
  });

  let state: InboxState = "ok";
  let reason: string | undefined;
  const items: InboxItem[] = [];
  if (!posts.ok) {
    state = stateFor(posts.error);
    reason = `Facebook rejected the comment read: ${posts.error}`;
  } else {
    for (const entry of asArray(asRecord(posts.data).data)) {
      const post = asRecord(entry);
      const permalink = str(post.permalink_url) || undefined;
      items.push(...flattenComments(parseGraphComments(post.comments), permalink));
    }
  }

  // Messenger. A Page token without pages_messaging still posts fine, so this failure is
  // reported next to the comments instead of failing the whole source.
  const conversations = await graphGet(`${encodeURIComponent(pageId)}/conversations`, {
    platform: "messenger",
    fields: "id,participants,updated_time,snippet,unread_count",
    limit: "20",
    access_token: conn.access_token,
  });

  let messageState: InboxState = "ok";
  let messageReason: string | undefined;
  const messages: InboxItem[] = [];
  if (!conversations.ok) {
    messageState = stateFor(conversations.error);
    messageReason = `Facebook rejected the Messenger read: ${conversations.error}`;
  } else {
    for (const entry of asArray(asRecord(conversations.data).data)) {
      const thread = asRecord(entry);
      const threadId = str(thread.id);
      if (!threadId) continue;
      const participants = asArray(asRecord(thread.participants).data).map(asRecord);
      const other = participants.find((person) => str(person.id) && str(person.id) !== pageId);
      const person = other ?? participants[0];
      messages.push({
        id: threadId,
        kind: "dm",
        author: str(person?.name) || str(person?.username) || "Messenger user",
        text: str(thread.snippet) || "(No text in this message.)",
        createdAt: iso(thread.updated_time),
        ...(str(person?.id) ? { recipientId: str(person?.id) } : {}),
      });
    }
  }

  return {
    ...base,
    state,
    ...(reason ? { reason } : {}),
    items,
    messages,
    messageState,
    ...(messageReason ? { messageReason } : {}),
  };
}

/* -------------------------------- Instagram --------------------------------- */

async function readInstagram(accountId: string): Promise<InboxSource> {
  const base = { platform: "instagram" as const, label: LABELS.instagram };
  const conn = connection(accountId, "instagram");
  if (!conn?.access_token || !conn.external_id) {
    return {
      ...base,
      state: "not_connected",
      reason: "Instagram is not connected. Add a professional account token in Social → Channels.",
      items: [],
      messages: [],
      messageState: "not_connected",
      messageReason: "Instagram messages are read only when the account is connected.",
    };
  }

  const media = await graphGet(`${encodeURIComponent(conn.external_id)}/media`, {
    fields:
      "id,caption,permalink,timestamp," +
      "comments.limit(25){id,text,username,timestamp,replies.limit(5){id,text,username,timestamp}}",
    limit: "10",
    access_token: conn.access_token,
  });

  let state: InboxState = "ok";
  let reason: string | undefined;
  const items: InboxItem[] = [];
  if (!media.ok) {
    state = stateFor(media.error);
    reason = `Instagram rejected the comment read: ${media.error}`;
  } else {
    for (const entry of asArray(asRecord(media.data).data)) {
      const post = asRecord(entry);
      const permalink = str(post.permalink) || undefined;
      for (const raw of asArray(asRecord(post.comments).data)) {
        const comment = asRecord(raw);
        const id = str(comment.id);
        const text = str(comment.text);
        if (!id || !text.trim()) continue;
        items.push({
          id,
          kind: "comment",
          author: str(comment.username) || "Instagram user",
          text,
          createdAt: iso(comment.timestamp),
          ...(permalink ? { url: permalink } : {}),
        });
        for (const rawReply of asArray(asRecord(comment.replies).data)) {
          const reply = asRecord(rawReply);
          const replyId = str(reply.id);
          const replyText = str(reply.text);
          if (!replyId || !replyText.trim()) continue;
          items.push({
            id: replyId,
            kind: "comment",
            author: str(reply.username) || "Instagram user",
            text: replyText,
            createdAt: iso(reply.timestamp),
            ...(permalink ? { url: permalink } : {}),
            replyTo: id,
          });
        }
      }
    }
  }

  const conversations = await graphGet(`${encodeURIComponent(conn.external_id)}/conversations`, {
    platform: "instagram",
    fields: "id,participants,updated_time,snippet",
    limit: "20",
    access_token: conn.access_token,
  });

  let messageState: InboxState = "ok";
  let messageReason: string | undefined;
  const messages: InboxItem[] = [];
  if (!conversations.ok) {
    messageState = stateFor(conversations.error);
    messageReason = `Instagram rejected the message read: ${conversations.error}`;
  } else {
    for (const entry of asArray(asRecord(conversations.data).data)) {
      const thread = asRecord(entry);
      const threadId = str(thread.id);
      if (!threadId) continue;
      const participants = asArray(asRecord(thread.participants).data).map(asRecord);
      const other = participants.find((person) => str(person.id) !== conn.external_id);
      const person = other ?? participants[0];
      messages.push({
        id: threadId,
        kind: "dm",
        author: str(person?.username) || str(person?.name) || "Instagram user",
        text: str(thread.snippet) || "(No text in this message.)",
        createdAt: iso(thread.updated_time),
        ...(str(person?.id) ? { recipientId: str(person?.id) } : {}),
      });
    }
  }

  return {
    ...base,
    state,
    ...(reason ? { reason } : {}),
    items,
    messages,
    messageState,
    ...(messageReason ? { messageReason } : {}),
  };
}

/* -------------------------------- LinkedIn ---------------------------------- */

function linkedinMember(actor: unknown): string {
  const urn = str(actor);
  if (!urn) return "LinkedIn member";
  const tail = urn.split(":").pop() ?? "";
  return tail ? `LinkedIn member ${tail.slice(0, 8)}` : "LinkedIn member";
}

async function readLinkedIn(accountId: string): Promise<InboxSource> {
  const base = { platform: "linkedin" as const, label: LABELS.linkedin };
  const conn = connection(accountId, "linkedin");
  if (!conn?.access_token || !conn.external_id) {
    return {
      ...base,
      state: "not_connected",
      reason: "The LinkedIn Page is not connected. Add the organization ID and token in Social → Channels.",
      items: [],
      messages: [],
      messageState: "not_connected",
      messageReason: "LinkedIn messages are read only when the Page is connected.",
    };
  }

  const organization = `urn:li:organization:${conn.external_id.trim()}`;
  const posts = await requestJson(
    `https://api.linkedin.com/rest/posts?author=${encodeURIComponent(organization)}` +
      "&q=author&count=5&sortBy=LAST_MODIFIED",
    { headers: LINKEDIN_HEADERS(conn.access_token) },
  );

  if (!posts.ok) {
    return {
      ...base,
      state: stateFor(posts.error),
      reason: `LinkedIn rejected the post read: ${posts.error}`,
      items: [],
      messages: [],
      messageState: "error",
      messageReason: "LinkedIn Page messages need a separate messaging API that this app does not use.",
    };
  }

  const items: InboxItem[] = [];
  let state: InboxState = "ok";
  let reason: string | undefined;

  for (const entry of asArray(asRecord(posts.data).elements)) {
    const post = asRecord(entry);
    const postUrn = str(post.id);
    if (!postUrn) continue;
    const postUrl = `https://www.linkedin.com/feed/update/${postUrn}/`;
    const comments = await requestJson(
      `https://api.linkedin.com/rest/socialActions/${encodeURIComponent(postUrn)}/comments?count=20`,
      { headers: LINKEDIN_HEADERS(conn.access_token) },
    );
    if (!comments.ok) {
      state = stateFor(comments.error);
      reason = `LinkedIn rejected the comment read: ${comments.error}`;
      break;
    }
    for (const raw of asArray(asRecord(comments.data).elements)) {
      const comment = asRecord(raw);
      const commentId = str(comment.id);
      const text = str(asRecord(comment.message).text);
      if (!commentId || !text.trim()) continue;
      items.push({
        id: `${postUrn}::${commentId}`,
        kind: "comment",
        author: linkedinMember(comment.actor),
        text,
        createdAt: epochIso(asRecord(comment.created).time),
        url: postUrl,
      });
    }
  }

  return {
    ...base,
    state,
    ...(reason ? { reason } : {}),
    items,
    messages: [],
    messageState: "error",
    messageReason: "LinkedIn Page messages need a separate messaging API that this app does not use.",
  };
}

/* --------------------------------- reading ---------------------------------- */

export async function readInbox(accountId: string): Promise<InboxPayload> {
  const sources = await Promise.all([
    readFacebook(accountId),
    readInstagram(accountId),
    readX(accountId),
    readLinkedIn(accountId),
  ]);
  return { ok: true, sources, fetchedAt: new Date().toISOString() };
}

/* --------------------------------- replying --------------------------------- */

function clampText(platform: InboxPlatform, text: string): { ok: true; text: string } | { ok: false; error: string } {
  const clean = text.trim();
  if (clean.length < 1) return { ok: false, error: "Write a reply first." };
  const max = platform === "x" ? 280 : 2_000;
  if (clean.length > max) {
    return { ok: false, error: `Keep the reply under ${max} characters.` };
  }
  return { ok: true, text: clean };
}

function platformOf(value: string): InboxPlatform | null {
  return value === "x" || value === "facebook" || value === "instagram" || value === "linkedin"
    ? value
    : null;
}

export async function sendInboxReply(
  accountId: string,
  actor: string,
  input: InboxReplyInput,
): Promise<InboxOutcome> {
  const platform = platformOf(input.platform);
  if (!platform) return { ok: false, error: "Unknown platform." };
  const clean = clampText(platform, input.text);
  if (!clean.ok) return { ok: false, error: clean.error };

  const conn = connection(accountId, platform);
  if (!conn?.access_token) {
    return { ok: false, error: `${LABELS[platform]} is not connected.` };
  }

  if (input.type === "dm.reply") {
    if (input.kind === "comment") {
      return { ok: false, error: "That item is a comment, not a message. Refresh the inbox." };
    }
    const conversationId = (input.conversationId || input.itemId).trim();
    const recipientId = (input.recipientId ?? "").trim();
    if (!conversationId) return { ok: false, error: "This message has no thread id." };
    if (!recipientId) return { ok: false, error: "This message has no recipient id." };

    if (platform === "facebook" || platform === "instagram") {
      const response = await requestJson(`${GRAPH}/${encodeURIComponent(conversationId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: { id: recipientId },
          messaging_type: "RESPONSE",
          message: { text: clean.text },
        }),
      });
      if (!response.ok) {
        return { ok: false, error: `${LABELS[platform]} rejected the message: ${response.error}` };
      }
      logAudit(accountId, null, `Replied to a ${LABELS[platform]} message`, actor, "sent", null);
      return { ok: true, message: `Message sent to ${LABELS[platform]}.` };
    }

    return {
      ok: false,
      error: `${LABELS[platform]} messages cannot be sent from this app.`,
    };
  }

  const itemId = input.itemId.trim();
  if (!itemId) return { ok: false, error: "This item has no id. Refresh the inbox." };

  if (platform === "facebook") {
    const response = await graphPost(`${encodeURIComponent(itemId)}/comments`, {
      message: clean.text,
      access_token: conn.access_token,
    });
    if (!response.ok) {
      return { ok: false, error: `Facebook rejected the reply: ${response.error}` };
    }
    logAudit(accountId, null, "Replied to a Facebook comment", actor, "sent", null);
    return { ok: true, message: "Reply posted to Facebook." };
  }

  if (platform === "instagram") {
    const response = await graphPost(`${encodeURIComponent(itemId)}/replies`, {
      message: clean.text,
      access_token: conn.access_token,
    });
    if (!response.ok) {
      return { ok: false, error: `Instagram rejected the reply: ${response.error}` };
    }
    logAudit(accountId, null, "Replied to an Instagram comment", actor, "sent", null);
    return { ok: true, message: "Reply posted to Instagram." };
  }

  if (platform === "linkedin") {
    const postUrn = itemId.split("::")[0];
    if (!postUrn.startsWith("urn:li:")) {
      return { ok: false, error: "This comment has no post id. Refresh the inbox." };
    }
    const response = await requestJson(
      `https://api.linkedin.com/rest/socialActions/${encodeURIComponent(postUrn)}/comments`,
      {
        method: "POST",
        headers: { ...LINKEDIN_HEADERS(conn.access_token), "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: `urn:li:organization:${conn.external_id.trim()}`,
          object: postUrn,
          message: { text: clean.text },
        }),
      },
    );
    if (!response.ok) {
      return { ok: false, error: `LinkedIn rejected the reply: ${response.error}` };
    }
    logAudit(accountId, null, "Replied to a LinkedIn post", actor, "sent", null);
    return { ok: true, message: "Reply added to the LinkedIn post thread." };
  }

  const response = await requestJson("https://api.x.com/2/tweets", {
    method: "POST",
    headers: { ...X_HEADERS(conn.access_token), "Content-Type": "application/json" },
    body: JSON.stringify({
      text: clean.text,
      reply: { in_reply_to_tweet_id: itemId },
    }),
  });
  if (!response.ok) {
    return { ok: false, error: `X rejected the reply: ${response.error}` };
  }
  logAudit(accountId, null, "Replied to an X mention", actor, "sent", null);
  return { ok: true, message: "Reply posted to X." };
}
