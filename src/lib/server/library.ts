import { mkdirSync, unlinkSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import nodePath from "node:path";
import { all, execute, one } from "./db";
import { newId } from "./crypto";

/**
 * Asset library. A file the owner uploads once can be attached to any post, and the public
 * address below is the one a social platform fetches. Nothing is generated: an empty table
 * means an empty library.
 */

const DIR = nodePath.join(process.cwd(), ".data", "library");
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_NAME = 120;
const ID = /^med_[a-f0-9]{18}$/;

/** The MIME types we can preview in a browser and that the social platforms accept. */
const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

export type MediaAsset = {
  id: string;
  workspaceId: string | null;
  name: string;
  mime: string;
  bytes: number;
  createdAt: string;
  createdBy: string;
  /** Full address when PUBLIC_BASE_URL is set, otherwise a path on this server. */
  url: string;
};

type AssetRow = {
  id: string;
  account_id: string;
  workspace_id: string | null;
  name: string;
  mime: string;
  bytes: number;
  path: string;
  created_at: string;
  created_by: string;
};

export type AssetOutcome =
  | { ok: true; asset: MediaAsset }
  | { ok: false; error: string };

let ensured = false;

export function ensureTable(): void {
  if (ensured) return;
  execute(`
    CREATE TABLE IF NOT EXISTS media_assets (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      workspace_id TEXT,
      name TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      path TEXT NOT NULL,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL
    )
  `);
  try {
    execute(
      "CREATE INDEX IF NOT EXISTS idx_media_assets_account ON media_assets(account_id, created_at)",
    );
  } catch {
    // An index only speeds reads. It never blocks an upload.
  }
  ensured = true;
}

export function assetDir(): string {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  return DIR;
}

export function maxAssetBytes(): number {
  return MAX_BYTES;
}

/** A full public address when the owner set one. Platforms cannot fetch a relative path. */
export function publicUrl(id: string): string {
  const base = (process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const pathName = `/api/public/media/${id}`;
  return base ? `${base}${pathName}` : pathName;
}

export function hasPublicBase(): boolean {
  return Boolean((process.env.PUBLIC_BASE_URL ?? "").trim());
}

/** The MIME type a stored file is served with, or null when the type is not allowed. */
export function extensionFor(mime: string): string | null {
  return EXTENSIONS[mime.toLowerCase().split(";")[0]?.trim() ?? ""] ?? null;
}

/**
 * Some browsers send an empty type for a file they do not know. Fall back to the name's
 * extension only to pick the served type; the stored name is always generated below.
 */
function mimeFor(name: string, declared: string): string {
  const typed = declared.toLowerCase().split(";")[0]?.trim() ?? "";
  if (typed) return typed;
  const extension = nodePath.extname(name).toLowerCase().replace(/^\./, "");
  if (extension === "jpeg") return "image/jpeg";
  const match = Object.entries(EXTENSIONS).find(([, value]) => value === extension);
  return match?.[0] ?? "";
}

function cleanName(value: string, fallback: string): string {
  const base = nodePath.basename(value.trim()).replace(/[\u0000-\u001f]/g, "");
  const short = base.slice(0, MAX_NAME).trim();
  return short || fallback;
}

function toAsset(row: AssetRow): MediaAsset {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    mime: row.mime,
    bytes: Number(row.bytes) || 0,
    createdAt: row.created_at,
    createdBy: row.created_by,
    url: publicUrl(row.id),
  };
}

export function listAssets(accountId: string, workspaceId?: string): MediaAsset[] {
  ensureTable();
  const rows = workspaceId
    ? all<AssetRow>(
        `SELECT id, account_id, workspace_id, name, mime, bytes, path, created_at, created_by
         FROM media_assets WHERE account_id = ? AND workspace_id = ?
         ORDER BY created_at DESC LIMIT 200`,
        [accountId, workspaceId],
      )
    : all<AssetRow>(
        `SELECT id, account_id, workspace_id, name, mime, bytes, path, created_at, created_by
         FROM media_assets WHERE account_id = ?
         ORDER BY created_at DESC LIMIT 200`,
        [accountId],
      );
  return rows.map(toAsset);
}

export async function saveAsset(
  accountId: string,
  actor: string,
  input: { name: string; mime: string; data: Buffer; workspaceId?: string },
): Promise<AssetOutcome> {
  ensureTable();
  if (!accountId) return { ok: false, error: "No account for this upload." };
  if (!input.data || input.data.byteLength === 0) {
    return { ok: false, error: "The file is empty." };
  }
  if (input.data.byteLength > MAX_BYTES) {
    return { ok: false, error: "Files must be 15 MB or smaller." };
  }
  const mime = mimeFor(input.name, input.mime);
  const extension = extensionFor(mime);
  if (!extension) {
    return {
      ok: false,
      error: "Use a PNG, JPEG, WebP, GIF, MP4 or MOV file.",
    };
  }

  let workspaceId: string | null = input.workspaceId?.trim() || null;
  if (workspaceId) {
    const owned = one<{ id: string }>(
      "SELECT id FROM workspaces WHERE id = ? AND account_id = ?",
      [workspaceId, accountId],
    );
    if (!owned) return { ok: false, error: "That workspace does not belong to this account." };
    workspaceId = owned.id;
  }

  const id = newId("med");
  // The stored name is ours, never the upload's: a name cannot choose a path or an extension.
  const fileName = `${id}.${extension}`;
  const filePath = nodePath.join(DIR, fileName);
  const now = new Date().toISOString();
  const name = cleanName(input.name, `${id}.${extension}`);

  try {
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    await writeFile(filePath, input.data, { mode: 0o600 });
  } catch (error) {
    return {
      ok: false,
      error: `Could not save the file: ${error instanceof Error ? error.message : "disk error"}`,
    };
  }

  try {
    execute(
      `INSERT INTO media_assets
        (id, account_id, workspace_id, name, mime, bytes, path, created_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, accountId, workspaceId, name, mime, input.data.byteLength, fileName, now, actor],
    );
  } catch (error) {
    try {
      unlinkSync(filePath);
    } catch {
      // The row is what makes the file reachable, so a failed insert leaves nothing usable.
    }
    return {
      ok: false,
      error: `Could not record the file: ${error instanceof Error ? error.message : "database error"}`,
    };
  }

  const row = one<AssetRow>(
    `SELECT id, account_id, workspace_id, name, mime, bytes, path, created_at, created_by
     FROM media_assets WHERE id = ? AND account_id = ?`,
    [id, accountId],
  );
  if (!row) return { ok: false, error: "The file was saved but could not be read back." };
  return { ok: true, asset: toAsset(row) };
}

export function deleteAsset(
  accountId: string,
  id: string,
): { ok: true } | { ok: false; error: string } {
  ensureTable();
  if (!ID.test(id)) return { ok: false, error: "Unknown asset." };
  const row = one<{ path: string }>(
    "SELECT path FROM media_assets WHERE id = ? AND account_id = ?",
    [id, accountId],
  );
  if (!row) return { ok: false, error: "Unknown asset." };

  const filePath = nodePath.join(DIR, nodePath.basename(row.path));
  try {
    unlinkSync(filePath);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== "ENOENT") {
      return { ok: false, error: "The file is in use and was not deleted." };
    }
  }
  execute("DELETE FROM media_assets WHERE id = ? AND account_id = ?", [id, accountId]);
  return { ok: true };
}

/** Lookup for the public route. The id is the credential: it is random and long. */
export function assetById(
  id: string,
): { mime: string; bytes: number; path: string; name: string } | null {
  ensureTable();
  if (!ID.test(id)) return null;
  const row = one<{ mime: string; bytes: number; path: string; name: string }>(
    "SELECT mime, bytes, path, name FROM media_assets WHERE id = ?",
    [id],
  );
  if (!row) return null;
  return {
    mime: row.mime,
    bytes: Number(row.bytes) || 0,
    path: nodePath.basename(row.path),
    name: row.name,
  };
}
