import { cookies } from "next/headers";
import { getDb, execute, one } from "./db";
import { hashPassword, newId, newToken, verifyPassword } from "./crypto";
import { seedAccount } from "./seed";

export const SESSION_COOKIE = process.env.SESSION_COOKIE ?? "marketing_ai_session";
const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  accountId: string;
  name: string;
  email: string;
  accountName: string;
};

type UserRow = {
  id: string;
  account_id: string;
  name: string;
  email: string;
  password_hash: string;
  account_name: string;
};

function toSessionUser(row: UserRow): SessionUser {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    email: row.email,
    accountName: row.account_name,
  };
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = one<UserRow>(
    `SELECT u.id, u.account_id, u.name, u.email, u.password_hash, a.name AS account_name
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     JOIN accounts a ON a.id = u.account_id
     WHERE s.token = ? AND s.expires_at > ?`,
    [token, new Date().toISOString()],
  );
  return row ? toSessionUser(row) : null;
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  execute(
    "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    [token, userId, expiresAt, new Date().toISOString()],
  );
  return { token, expiresAt };
}

export function destroySession(token: string) {
  execute("DELETE FROM sessions WHERE token = ?", [token]);
}

export function loginUser(email: string, password: string): SessionUser | null {
  const row = one<UserRow>(
    `SELECT u.id, u.account_id, u.name, u.email, u.password_hash, a.name AS account_name
     FROM users u JOIN accounts a ON a.id = u.account_id
     WHERE u.email = ?`,
    [email.trim().toLowerCase()],
  );
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  execute("DELETE FROM sessions WHERE expires_at <= ?", [new Date().toISOString()]);
  return toSessionUser(row);
}

export function signupUser(
  name: string,
  email: string,
  password: string,
): { user: SessionUser } | { error: string } {
  const cleanName = name.trim().slice(0, 80);
  const cleanEmail = email.trim().toLowerCase();
  if (cleanName.length < 2) return { error: "Enter your name." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) return { error: "Enter a valid email." };
  if (password.length < 8) return { error: "Use at least 8 characters for your password." };
  if (one<{ id: string }>("SELECT id FROM users WHERE email = ?", [cleanEmail])) {
    return { error: "An account with that email already exists." };
  }

  const accountId = newId("acc");
  const userId = newId("usr");
  const now = new Date().toISOString();
  execute("INSERT INTO accounts (id, name, created_at) VALUES (?, ?, ?)", [
    accountId,
    `${cleanName}'s workspace`,
    now,
  ]);
  execute(
    `INSERT INTO users (id, account_id, name, email, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, accountId, cleanName, cleanEmail, hashPassword(password), now],
  );
  seedAccount(getDb(), accountId);

  return {
    user: {
      id: userId,
      accountId,
      name: cleanName,
      email: cleanEmail,
      accountName: `${cleanName}'s workspace`,
    },
  };
}
