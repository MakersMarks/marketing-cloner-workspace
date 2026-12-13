import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDb } from "./db";

/**
 * A daily copy of the database, kept on the same disk as the file it copies.
 * It protects against a damaged file or a bad write, not against the whole disk being wiped:
 * download the newest file from the host's file manager now and then for that.
 */

const KEEP = 14;
const FILE_NAME = /^marketing-ai-\d{4}-\d{2}-\d{2}\.db$/;

export type BackupResult = {
  created: boolean;
  file: string;
  message: string;
};

export function databaseFile(): string {
  return process.env.DATABASE_PATH ?? path.join(process.cwd(), ".data", "marketing-ai.db");
}

export function backupDir(): string {
  return path.join(path.dirname(databaseFile()), "backups");
}

function stamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function quote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function checkFile(file: string): string | null {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = copy.prepare("PRAGMA integrity_check").all() as Record<string, unknown>[];
    const first = rows.length > 0 ? String(Object.values(rows[0])[0]) : "no result";
    const pages = copy.prepare("PRAGMA page_count").get() as Record<string, unknown> | undefined;
    if (first !== "ok") return `The copy failed its own check: ${first}.`;
    if (!pages || Number(Object.values(pages)[0]) <= 0) return "The copy has no pages.";
    return null;
  } finally {
    copy.close();
  }
}

/** Delete old copies, newest kept first. Never deletes the copy just written. */
function prune(keepFile: string): void {
  const files = readdirSync(backupDir())
    .filter((name) => FILE_NAME.test(name))
    .sort()
    .reverse();
  for (const name of files.slice(KEEP)) {
    const file = path.join(backupDir(), name);
    if (file === keepFile) continue;
    try {
      unlinkSync(file);
    } catch (error) {
      console.warn("Could not remove an old backup", file, error);
    }
  }
}

/**
 * Write one copy for today, if today's copy is not there yet.
 * It reads through the open database, so changes that live in the write-ahead log are included.
 */
export function runDailyBackup(now = new Date()): BackupResult {
  const source = databaseFile();
  const day = stamp(now);
  const target = path.join(backupDir(), `marketing-ai-${day}.db`);

  if (!existsSync(/* turbopackIgnore: true */ source)) {
    return { created: false, file: target, message: "No database file to copy." };
  }
  if (existsSync(/* turbopackIgnore: true */ target) && statSync(target).size > 0) {
    return {
      created: false,
      file: target,
      message: `Today's copy is already there (${statSync(target).size} bytes).`,
    };
  }
  if (existsSync(/* turbopackIgnore: true */ target)) unlinkSync(target);

  mkdirSync(backupDir(), { recursive: true });
  const temp = path.join(backupDir(), `marketing-ai-${day}.db.tmp`);
  if (existsSync(/* turbopackIgnore: true */ temp)) unlinkSync(temp);

  try {
    getDb().exec(`VACUUM INTO ${quote(temp)}`);
    const problem = checkFile(temp);
    if (problem) throw new Error(problem);
    if (existsSync(/* turbopackIgnore: true */ target)) unlinkSync(target);
    renameSync(temp, target);
    prune(target);
    const size = statSync(target).size;
    return { created: true, file: target, message: `Copied the database (${size} bytes).` };
  } catch (error) {
    if (existsSync(/* turbopackIgnore: true */ temp)) {
      try {
        unlinkSync(temp);
      } catch {
        /* a leftover temp file is harmless */
      }
    }
    const message = error instanceof Error ? error.message : String(error);
    return { created: false, file: target, message: `Copy failed: ${message}` };
  }
}

let lastTry = 0;
const RETRY_MS = 60 * 60 * 1000;

/** Called by the server ticker. It tries at most once an hour, so a broken disk cannot spam the log. */
export function runDailyBackupIfDue(): void {
  if (Date.now() - lastTry < RETRY_MS) return;
  lastTry = Date.now();
  const result = runDailyBackup();
  if (result.created) console.log("Daily database backup:", result.message, result.file);
  else if (result.message.startsWith("Copy failed")) console.error("Daily database backup:", result.message);
}
