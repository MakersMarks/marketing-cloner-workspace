import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { seedIfEmpty } from "./seed";

export type Param = string | number | bigint | null;

type GlobalWithDb = typeof globalThis & { __marketingAiDb?: DatabaseSync };

const globalStore = globalThis as GlobalWithDb;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  initials TEXT NOT NULL,
  accent TEXT NOT NULL,
  api_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  UNIQUE(account_id, key)
);
CREATE TABLE IF NOT EXISTS guardrail_settings (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  cap INTEGER NOT NULL DEFAULT 2000,
  threshold INTEGER NOT NULL DEFAULT 90,
  pause_enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS workspace_caps (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
  cap INTEGER NOT NULL DEFAULT 500,
  agents_enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL,
  role TEXT NOT NULL,
  signal TEXT NOT NULL,
  intent INTEGER NOT NULL DEFAULT 0,
  stage TEXT NOT NULL DEFAULT 'New',
  enriched INTEGER NOT NULL DEFAULT 0,
  owner TEXT NOT NULL DEFAULT 'Unassigned',
  value_cents INTEGER NOT NULL DEFAULT 0,
  fit INTEGER NOT NULL DEFAULT 50,
  region TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(account_id, email)
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  contact_id TEXT NOT NULL REFERENCES contacts(id),
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  value REAL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS journeys (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  goal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  trigger_event TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS journey_steps (
  id TEXT PRIMARY KEY,
  journey_id TEXT NOT NULL REFERENCES journeys(id) ON DELETE CASCADE,
  parent_id TEXT,
  branch_label TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  meta TEXT,
  config_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS enrollments (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  journey_id TEXT NOT NULL REFERENCES journeys(id),
  contact_id TEXT NOT NULL REFERENCES contacts(id),
  status TEXT NOT NULL DEFAULT 'active',
  current_step_id TEXT,
  branch_return_id TEXT,
  next_run_at TEXT NOT NULL,
  test_mode INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  last_error TEXT
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  contact_id TEXT NOT NULL REFERENCES contacts(id),
  enrollment_id TEXT,
  channel TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  provider TEXT NOT NULL,
  sent_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  channel TEXT NOT NULL,
  tone TEXT NOT NULL,
  brief TEXT NOT NULL,
  subject TEXT NOT NULL,
  paragraphs_json TEXT NOT NULL,
  cta TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review',
  checks_json TEXT NOT NULL DEFAULT '[]',
  provider TEXT NOT NULL,
  credits INTEGER NOT NULL DEFAULT 6,
  assets_json TEXT,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS voice_profiles (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  name TEXT NOT NULL,
  tones_json TEXT NOT NULL,
  banned_json TEXT NOT NULL,
  reading_level TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS knowledge (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS review_items (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  meta TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  entity_type TEXT,
  entity_id TEXT,
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT
);
CREATE TABLE IF NOT EXISTS agent_tasks (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  credits INTEGER NOT NULL,
  review_required INTEGER NOT NULL DEFAULT 0,
  agent TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready',
  last_run_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rules (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  detail TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run TEXT NOT NULL,
  tone TEXT NOT NULL DEFAULT 'ok',
  UNIQUE(account_id, key)
);
CREATE TABLE IF NOT EXISTS usage_ledger (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT REFERENCES workspaces(id),
  credits INTEGER NOT NULL,
  kind TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  state TEXT NOT NULL,
  entity TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS social_accounts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT REFERENCES workspaces(id),
  platform TEXT NOT NULL,
  handle TEXT NOT NULL,
  external_id TEXT NOT NULL DEFAULT '',
  access_token TEXT NOT NULL DEFAULT '',
  refresh_token TEXT NOT NULL DEFAULT '',
  client_id TEXT NOT NULL DEFAULT '',
  client_secret TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'connected',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(account_id, platform)
);
CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  platform TEXT NOT NULL,
  body TEXT NOT NULL,
  script_json TEXT NOT NULL DEFAULT '{}',
  research_id TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  scheduled_at TEXT,
  posted_at TEXT,
  external_id TEXT,
  external_url TEXT,
  media_path TEXT,
  card_path TEXT,
  cards_json TEXT,
  public_key TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS research_items (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  summary TEXT NOT NULL,
  angle TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 50,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS autopilot_settings (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  enabled INTEGER NOT NULL DEFAULT 0,
  posts_per_week INTEGER NOT NULL DEFAULT 3,
  require_approval INTEGER NOT NULL DEFAULT 1,
  workspace_id TEXT REFERENCES workspaces(id),
  last_run_at TEXT,
  last_result TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS content_slots (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  platform TEXT NOT NULL,
  weekday INTEGER NOT NULL,
  hour INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(account_id, platform, weekday, hour)
);
CREATE INDEX IF NOT EXISTS idx_slots_account ON content_slots(account_id, enabled);

CREATE TABLE IF NOT EXISTS brand_profiles (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  website TEXT NOT NULL,
  name TEXT NOT NULL,
  one_liner TEXT NOT NULL,
  audience TEXT NOT NULL,
  pillars_json TEXT NOT NULL DEFAULT '[]',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  offers_json TEXT NOT NULL DEFAULT '[]',
  pages_json TEXT NOT NULL DEFAULT '[]',
  provider TEXT NOT NULL,
  analyzed_at TEXT NOT NULL,
  colors_json TEXT
);
CREATE TABLE IF NOT EXISTS radar_terms (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  workspace_id TEXT REFERENCES workspaces(id),
  term TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'topic',
  created_at TEXT NOT NULL,
  UNIQUE(account_id, term)
);
CREATE TABLE IF NOT EXISTS radar_hits (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  term TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 50,
  published_at TEXT,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(account_id, url)
);
CREATE TABLE IF NOT EXISTS hook_variants (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  research_id TEXT NOT NULL,
  hook TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 50,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS integration_settings (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id),
  webhook_url TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_radar_hits_account ON radar_hits(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_hook_variants_research ON hook_variants(account_id, research_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contacts_account ON contacts(account_id);
CREATE INDEX IF NOT EXISTS idx_social_posts_due ON social_posts(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_social_posts_account ON social_posts(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_research_account ON research_items(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contacts_workspace ON contacts(workspace_id);
CREATE INDEX IF NOT EXISTS idx_events_contact ON events(contact_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_steps_journey ON journey_steps(journey_id, parent_id, sort);
CREATE INDEX IF NOT EXISTS idx_enrollments_due ON enrollments(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_enrollments_contact ON enrollments(contact_id);
CREATE INDEX IF NOT EXISTS idx_usage_account ON usage_ledger(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_account ON audit_log(account_id, created_at);
`;

function migrate(db: DatabaseSync) {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  ensureColumn(db, "social_posts", "card_path", "TEXT");
  ensureColumn(db, "social_posts", "cards_json", "TEXT");
  // Instagram fetches the card and the video itself, so each post needs an unguessable public key.
  ensureColumn(db, "social_posts", "public_key", "TEXT");
  ensureColumn(db, "social_accounts", "refresh_token", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "social_accounts", "client_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "social_accounts", "client_secret", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "social_accounts", "expires_at", "TEXT");
  ensureColumn(db, "brand_profiles", "colors_json", "TEXT");
  ensureColumn(db, "brand_profiles", "language", "TEXT NOT NULL DEFAULT ''");
  // Autopilot can also make one video per fresh story, with nobody watching.
  ensureColumn(db, "autopilot_settings", "auto_video", "INTEGER NOT NULL DEFAULT 0");
  const sampleFlagAdded = ensureColumn(db, "accounts", "is_sample", "INTEGER NOT NULL DEFAULT 0");
  // Two roles only: owners manage access and keys, editors write and schedule.
  ensureColumn(db, "users", "role", "TEXT NOT NULL DEFAULT 'owner'");
  // The seeded demo account says so in the UI. This is stored, not guessed from its name.
  // Flag it once, when an older database first gets the column. Running this on every start
  // would undo "Remove sample data" and lock a used demo account out of Autopilot for good.
  if (sampleFlagAdded) db.exec("UPDATE accounts SET is_sample = 1 WHERE id = 'acc_demo'");
  ensureSlotIndex(db);
}

/**
 * A unique slot index is what keeps two runs from booking the same minute. Older databases may
 * already contain such a collision (nothing prevented it before), so build the index defensively:
 * release the extra rows first, and never let index creation take the app down at boot.
 */
function ensureColumn(db: DatabaseSync, table: string, column: string, type: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    return true;
  }
  return false;
}

function ensureSlotIndex(db: DatabaseSync): void {
  const index = `CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_slot
    ON social_posts(account_id, platform, scheduled_at)
    WHERE scheduled_at IS NOT NULL AND status IN ('scheduled', 'pending_review')`;
  try {
    db.exec(index);
    return;
  } catch {
    db.exec(`
      UPDATE social_posts SET scheduled_at = NULL, status = 'draft'
      WHERE id IN (
        SELECT id FROM social_posts
        WHERE scheduled_at IS NOT NULL AND status IN ('scheduled', 'pending_review')
          AND rowid NOT IN (
            SELECT MAX(rowid) FROM social_posts
            WHERE scheduled_at IS NOT NULL AND status IN ('scheduled', 'pending_review')
            GROUP BY account_id, platform, scheduled_at
          )
      )`);
  }
  try {
    db.exec(index);
  } catch (error) {
    console.warn("Could not enforce one post per platform slot", error);
  }
}

export function getDb(): DatabaseSync {
  if (globalStore.__marketingAiDb) return globalStore.__marketingAiDb;
  const file =
    process.env.DATABASE_PATH ?? path.join(process.cwd(), ".data", "marketing-ai.db");
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  migrate(db);
  seedIfEmpty(db);
  globalStore.__marketingAiDb = db;
  return db;
}

export function all<T>(sql: string, params: Param[] = []): T[] {
  return getDb()
    .prepare(sql)
    .all(...params) as unknown as T[];
}

export function one<T>(sql: string, params: Param[] = []): T | undefined {
  return getDb()
    .prepare(sql)
    .get(...params) as unknown as T | undefined;
}

export function execute(sql: string, params: Param[] = []): number {
  const result = getDb()
    .prepare(sql)
    .run(...params);
  return Number(result.changes);
}

export function transaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec("BEGIN");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
