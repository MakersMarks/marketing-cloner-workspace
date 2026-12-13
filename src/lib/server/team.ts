import { all, execute, one } from "./db";
import { hashPassword, newId, newToken } from "./crypto";
import { createSession } from "./auth";

/**
 * Team access: two roles only.
 *
 * owner  - connects accounts, edits guardrails and keys, invites people.
 * editor - writes, drafts, schedules and publishes through the app.
 *
 * An invite is a single-use link with a random token. It expires after seven days and only
 * creates an editor. The users.role column is added by the database migration; this module
 * reads it and never changes the schema of an existing table.
 */

export type TeamRole = "owner" | "editor";

export type TeamMember = {
  id: string;
  name: string;
  email: string;
  role: TeamRole;
  createdAt: string;
};

export type TeamInvite = {
  token: string;
  email: string;
  role: TeamRole;
  createdAt: string;
  expiresAt: string;
  link: string;
};

export type InviteCheck =
  | { ok: true; token: string; email: string; role: TeamRole }
  | { ok: false; reason: string };

const INVITE_DAYS = 7;

let ensured = false;

function ensureTable(): void {
  if (ensured) return;
  execute(`
    CREATE TABLE IF NOT EXISTS team_invites (
      token TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT
    )
  `);
  try {
    execute(
      "CREATE INDEX IF NOT EXISTS idx_team_invites_account ON team_invites(account_id, created_at)",
    );
  } catch {
    // An index only speeds reads. It never blocks an invite.
  }
  ensured = true;
}

function isRole(value: string): value is TeamRole {
  return value === "owner" || value === "editor";
}

function cleanRole(value: string): TeamRole {
  return isRole(value) ? value : "editor";
}

function emailLooksValid(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

function appOrigin(): string | null {
  const base = (process.env.PUBLIC_BASE_URL ?? "").trim();
  if (!base) return null;
  try {
    return new URL(base).origin;
  } catch {
    return null;
  }
}

/**
 * Prefer the address the owner is using right now (a live host), then PUBLIC_BASE_URL, then a
 * relative path. A relative path still works in the browser that copies it.
 */
function linkFor(token: string, origin: string | null): string {
  const base = (origin ?? appOrigin() ?? "").replace(/\/+$/, "");
  return base ? `${base}/invite/${token}` : `/invite/${token}`;
}

/** The role stored for a user. The oldest user of an account is an owner if no role is stored. */
export function roleOf(userId: string): TeamRole | null {
  ensureTable();
  let row: { id: string; account_id: string; role: string | null } | undefined;
  try {
    row = one<{ id: string; account_id: string; role: string | null }>(
      "SELECT id, account_id, role FROM users WHERE id = ?",
      [userId],
    );
  } catch {
    // An older database has no role column yet. The app runs as its owner.
    return one<{ id: string }>("SELECT id FROM users WHERE id = ?", [userId]) ? "owner" : null;
  }
  if (!row) return null;
  if (cleanRole(row.role ?? "") === "editor") return "editor";

  // An account must always have an owner: the oldest user keeps that role.
  const owners = one<{ total: number }>(
    "SELECT COUNT(*) AS total FROM users WHERE account_id = ? AND role = 'owner'",
    [row.account_id],
  );
  if (!owners || owners.total === 0) {
    const oldest = one<{ id: string }>(
      "SELECT id FROM users WHERE account_id = ? ORDER BY created_at ASC LIMIT 1",
      [row.account_id],
    );
    if (oldest?.id === userId) return "owner";
    return "editor";
  }
  return "owner";
}

export function listMembers(accountId: string): TeamMember[] {
  const rows = all<{ id: string; name: string; email: string; role: string | null; created_at: string }>(
    "SELECT id, name, email, role, created_at FROM users WHERE account_id = ? ORDER BY created_at ASC",
    [accountId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: cleanRole(row.role ?? "owner"),
    createdAt: row.created_at,
  }));
}

export function listInvites(accountId: string, origin: string | null = null): TeamInvite[] {
  ensureTable();
  const now = new Date().toISOString();
  const rows = all<{
    token: string;
    email: string;
    role: string;
    created_at: string;
    expires_at: string;
  }>(
    `SELECT token, email, role, created_at, expires_at FROM team_invites
     WHERE account_id = ? AND used_at IS NULL AND expires_at > ?
     ORDER BY created_at DESC`,
    [accountId, now],
  );
  return rows.map((row) => ({
    token: row.token,
    email: row.email,
    role: cleanRole(row.role),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    link: linkFor(row.token, origin),
  }));
}

export function createInvite(
  accountId: string,
  actorName: string,
  email: string,
  role: string,
  origin: string | null = null,
): { ok: true; message: string; invite: TeamInvite } | { ok: false; error: string } {
  ensureTable();
  const cleanEmail = email.trim().toLowerCase().slice(0, 160);
  if (!emailLooksValid(cleanEmail)) return { ok: false, error: "Enter a valid email address." };
  if (cleanRole(role) !== "editor") {
    return { ok: false, error: "An invite can only add an editor. Only the owner manages access." };
  }
  if (one<{ id: string }>("SELECT id FROM users WHERE email = ?", [cleanEmail])) {
    return { ok: false, error: "That email already belongs to a member." };
  }
  const now = new Date();
  const live = one<{ token: string }>(
    `SELECT token FROM team_invites
     WHERE email = ? AND used_at IS NULL AND expires_at > ?`,
    [cleanEmail, now.toISOString()],
  );
  if (live) {
    return { ok: false, error: "That email already has a live invite. Copy it or revoke it first." };
  }

  const token = newToken();
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString();
  execute(
    `INSERT INTO team_invites (token, account_id, email, role, created_by, created_at, expires_at, used_at)
     VALUES (?, ?, ?, 'editor', ?, ?, ?, NULL)`,
    [token, accountId, cleanEmail, actorName, now.toISOString(), expiresAt],
  );
  return {
    ok: true,
    message: `Invite ready for ${cleanEmail}. Send the link yourself. It works once and expires in ${INVITE_DAYS} days.`,
    invite: {
      token,
      email: cleanEmail,
      role: "editor",
      createdAt: now.toISOString(),
      expiresAt,
      link: linkFor(token, origin),
    },
  };
}

export function revokeInvite(
  accountId: string,
  token: string,
): { ok: true; message: string } | { ok: false; error: string } {
  ensureTable();
  const row = one<{ token: string }>("SELECT token FROM team_invites WHERE account_id = ? AND token = ?", [
    accountId,
    token,
  ]);
  if (!row) return { ok: false, error: "That invite is not on this account." };
  execute("DELETE FROM team_invites WHERE account_id = ? AND token = ?", [accountId, token]);
  return { ok: true, message: "Invite revoked. The link no longer works." };
}

/** A reason a link cannot be used is returned as plain words, never as a generic failure. */
export function inviteByToken(token: string): InviteCheck {
  ensureTable();
  const row = one<{ token: string; email: string; role: string; expires_at: string; used_at: string | null }>(
    "SELECT token, email, role, expires_at, used_at FROM team_invites WHERE token = ?",
    [token],
  );
  if (!row) return { ok: false, reason: "This invite link is not valid." };
  if (row.used_at) return { ok: false, reason: "This invite was already used." };
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, reason: "This invite has expired. Ask the owner for a new link." };
  }
  return { ok: true, token: row.token, email: row.email, role: cleanRole(row.role) };
}

export function acceptInvite(
  token: string,
  name: string,
  password: string,
):
  | { ok: true; message: string; session: { token: string; expiresAt: string } }
  | { ok: false; error: string } {
  const invite = inviteByToken(token);
  if (!invite.ok) return { ok: false, error: invite.reason };

  const cleanName = name.trim().slice(0, 80);
  if (cleanName.length < 2) return { ok: false, error: "Enter your name." };
  if (password.length < 8) return { ok: false, error: "Use at least 8 characters for your password." };
  if (one<{ id: string }>("SELECT id FROM users WHERE email = ?", [invite.email])) {
    return { ok: false, error: "That email already belongs to a member. Sign in instead." };
  }

  const userId = newId("usr");
  const now = new Date().toISOString();
  const account = one<{ id: string }>("SELECT account_id AS id FROM team_invites WHERE token = ?", [token]);
  if (!account) return { ok: false, error: "This invite link is no longer valid." };

  execute(
    `INSERT INTO users (id, account_id, name, email, password_hash, role, created_at)
     VALUES (?, ?, ?, ?, ?, 'editor', ?)`,
    [userId, account.id, cleanName, invite.email, hashPassword(password), now],
  );
  execute("UPDATE team_invites SET used_at = ? WHERE token = ?", [now, token]);
  const session = createSession(userId);
  return {
    ok: true,
    message: `Welcome, ${cleanName}. You joined as an editor.`,
    session,
  };
}

export function setRole(
  accountId: string,
  actorId: string,
  memberId: string,
  role: string,
): { ok: true; message: string } | { ok: false; error: string } {
  if (roleOf(actorId) !== "owner") {
    return { ok: false, error: "Only the owner can change a role." };
  }
  if (role !== "editor") {
    return { ok: false, error: "The owner role cannot be handed out from this screen." };
  }
  const target = one<{ id: string; role: string | null }>(
    "SELECT id, role FROM users WHERE id = ? AND account_id = ?",
    [memberId, accountId],
  );
  if (!target) return { ok: false, error: "That member is not on this account." };
  if (target.id === actorId) return { ok: false, error: "You cannot change your own role." };
  if (cleanRole(target.role ?? "owner") !== "editor") {
    const owners = one<{ total: number }>(
      "SELECT COUNT(*) AS total FROM users WHERE account_id = ? AND role = 'owner'",
      [accountId],
    );
    if (!owners || owners.total <= 1) {
      return { ok: false, error: "An account needs one owner. Add another owner first." };
    }
  }
  execute("UPDATE users SET role = 'editor' WHERE id = ? AND account_id = ?", [memberId, accountId]);
  return { ok: true, message: "That member is now an editor." };
}
