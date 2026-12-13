/**
 * Bluesky search and replies over the AT Protocol.
 *
 * There is no developer app, no review and no fee. The owner makes an app password in
 * Bluesky settings and puts the handle and that password on the server. The app password
 * can be cancelled on its own, so the account password never leaves the owner.
 *
 * Public post search uses the public AppView and needs no session. A reply needs a session
 * from `com.atproto.server.createSession` and a record written with
 * `com.atproto.repo.createRecord`. Nothing is invented here: a missing key or a refused call
 * comes back as a plain reason.
 */

const TIMEOUT = 20_000;
const PDS = (process.env.BLUESKY_SERVICE ?? "https://bsky.social").replace(/\/$/, "");
const PUBLIC_APPVIEW = "https://public.api.bsky.app";
const MAX_GRAPHEMES = 300;

export type BlueskyCreds = { handle: string; password: string };

export function blueskyEnv(): BlueskyCreds | null {
  const handle = (process.env.BLUESKY_HANDLE ?? "").trim().replace(/^@/, "");
  const password = (process.env.BLUESKY_APP_PASSWORD ?? "").trim();
  if (!handle || !password) return null;
  return { handle, password };
}

export type BlueskyPost = {
  uri: string;
  cid: string;
  author: string;
  text: string;
  createdAt: string;
  url: string;
};

type Session = { token: string; did: string; handle: string; expiresAt: number };

let session: Session | null = null;

function shortReason(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").slice(0, 200);
}

function postUrl(handle: string, uri: string): string {
  const rkey = uri.split("/").pop() ?? "";
  if (!handle || !rkey) return "";
  return `https://bsky.app/profile/${handle}/post/${rkey}`;
}

async function login(
  creds: BlueskyCreds,
): Promise<{ ok: true; session: Session } | { ok: false; error: string }> {
  if (session && session.expiresAt > Date.now() + 60_000) return { ok: true, session };
  try {
    const response = await fetch(`${PDS}/xrpc/com.atproto.server.createSession`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ identifier: creds.handle, password: creds.password }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      accessJwt?: string;
      did?: string;
      handle?: string;
      message?: string;
      error?: string;
    };
    if (!response.ok || !payload.accessJwt || !payload.did) {
      return {
        ok: false,
        error: `Bluesky refused the login: ${shortReason(payload.message ?? payload.error ?? `http_${response.status}`)}. Check the handle and the app password.`,
      };
    }
    session = {
      token: payload.accessJwt,
      did: payload.did,
      handle: payload.handle ?? creds.handle,
      // Bluesky access tokens last about two hours. A fresh login is cheaper than a retry loop.
      expiresAt: Date.now() + 90 * 60 * 1_000,
    };
    return { ok: true, session };
  } catch (error) {
    return {
      ok: false,
      error: `Bluesky login failed: ${error instanceof Error ? error.message : "network error"}.`,
    };
  }
}

export async function searchBluesky(
  query: string,
  limitPerQuery = 12,
): Promise<{ items: BlueskyPost[]; error?: string }> {
  const clean = query.trim().slice(0, 300);
  if (!clean) return { items: [], error: "No search words were set from the brand." };
  const limit = Math.min(25, Math.max(1, Math.round(limitPerQuery)));
  const url =
    `${PUBLIC_APPVIEW}/xrpc/app.bsky.feed.searchPosts` +
    `?q=${encodeURIComponent(clean)}&limit=${limit}&sort=latest`;
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      posts?: {
        uri?: string;
        cid?: string;
        author?: { handle?: string; did?: string };
        record?: { text?: string; createdAt?: string };
        indexedAt?: string;
      }[];
      message?: string;
      error?: string;
    };
    if (!response.ok) {
      return {
        items: [],
        error: `Bluesky search refused (${shortReason(payload.message ?? payload.error ?? `http_${response.status}`)}).`,
      };
    }
    const items: BlueskyPost[] = [];
    for (const post of payload.posts ?? []) {
      const text = (post.record?.text ?? "").trim();
      if (!post.uri || !post.cid || text.length < 20) continue;
      const handle = post.author?.handle ?? "";
      items.push({
        uri: post.uri,
        cid: post.cid,
        author: handle ? `@${handle}` : "Bluesky user",
        text: text.slice(0, 1_200),
        createdAt: post.record?.createdAt ?? post.indexedAt ?? new Date().toISOString(),
        url: postUrl(handle, post.uri),
      });
    }
    return { items };
  } catch (error) {
    return {
      items: [],
      error: `Bluesky search failed: ${error instanceof Error ? error.message : "network error"}.`,
    };
  }
}

type Facet = {
  index: { byteStart: number; byteEnd: number };
  features: { $type: string; uri: string }[];
};

function linkFacets(text: string): Facet[] {
  const encoder = new TextEncoder();
  const facets: Facet[] = [];
  for (const match of text.matchAll(/https?:\/\/[^\s]+/g)) {
    const raw = match[0].replace(/[.,;:!?)]+$/, "");
    const start = match.index ?? 0;
    const byteStart = encoder.encode(text.slice(0, start)).length;
    const byteEnd = byteStart + encoder.encode(raw).length;
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: "app.bsky.richtext.facet#link", uri: raw }],
    });
  }
  return facets;
}

export async function replyOnBluesky(
  postUri: string,
  text: string,
): Promise<{ ok: true; message: string; url: string } | { ok: false; error: string }> {
  const creds = blueskyEnv();
  if (!creds) {
    return {
      ok: false,
      error: "Bluesky keys are not set on the server. Add BLUESKY_HANDLE and BLUESKY_APP_PASSWORD.",
    };
  }
  const clean = text.trim();
  const length = Array.from(clean).length;
  if (length === 0) return { ok: false, error: "The reply is empty." };
  if (length > MAX_GRAPHEMES) {
    return {
      ok: false,
      error: `Bluesky allows ${MAX_GRAPHEMES} characters. This reply has ${length}. Shorten it and send again.`,
    };
  }
  if (!/^at:\/\//.test(postUri)) {
    return { ok: false, error: "This thread has no Bluesky record address, so it cannot be answered." };
  }

  const auth = await login(creds);
  if (!auth.ok) return { ok: false, error: auth.error };

  try {
    const lookup = await fetch(
      `${PUBLIC_APPVIEW}/xrpc/app.bsky.feed.getPosts?uris=${encodeURIComponent(postUri)}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT) },
    );
    const found = (await lookup.json().catch(() => ({}))) as {
      posts?: {
        uri?: string;
        cid?: string;
        record?: { reply?: { root?: { uri?: string; cid?: string } } };
      }[];
      message?: string;
    };
    const parent = found.posts?.[0];
    if (!lookup.ok || !parent?.uri || !parent.cid) {
      return {
        ok: false,
        error: `Bluesky could not read that post (${shortReason(found.message ?? `http_${lookup.status}`)}). It may be deleted.`,
      };
    }
    const parentRef = { uri: parent.uri, cid: parent.cid };
    const rootRef =
      parent.record?.reply?.root?.uri && parent.record?.reply?.root?.cid
        ? { uri: parent.record.reply.root.uri, cid: parent.record.reply.root.cid }
        : parentRef;

    const facets = linkFacets(clean);
    const record: Record<string, unknown> = {
      $type: "app.bsky.feed.post",
      text: clean,
      createdAt: new Date().toISOString(),
      langs: ["en"],
      reply: { root: rootRef, parent: parentRef },
    };
    if (facets.length > 0) record.facets = facets;

    const response = await fetch(`${PDS}/xrpc/com.atproto.repo.createRecord`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${auth.session.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        repo: auth.session.did,
        collection: "app.bsky.feed.post",
        record,
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      uri?: string;
      cid?: string;
      message?: string;
      error?: string;
    };
    if (!response.ok || !payload.uri) {
      session = null;
      return {
        ok: false,
        error: `Bluesky refused the reply: ${shortReason(payload.message ?? payload.error ?? `http_${response.status}`)}.`,
      };
    }
    return {
      ok: true,
      message: "Reply posted on Bluesky.",
      url: postUrl(auth.session.handle, payload.uri),
    };
  } catch (error) {
    return {
      ok: false,
      error: `Bluesky request failed: ${error instanceof Error ? error.message : "network error"}.`,
    };
  }
}
