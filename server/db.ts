import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type ExchangeStatus = 'draft' | 'drawn' | 'needs_attention';
export type ParticipantRole = 'organizer' | 'participant';
export type ParticipantStatus = 'active' | 'withdrawn';

const defaultDbPath = path.resolve(process.cwd(), 'data', 'secret-santa.db');

let dbInstance: Database.Database | null = null;

export function getDb(customPath?: string): Database.Database {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const dbPath = customPath || process.env.SQLITE_DB_PATH || defaultDbPath;
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  initSchema(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exchanges (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      budget_cents INTEGER NOT NULL DEFAULT 5000,
      currency TEXT NOT NULL DEFAULT 'USD',
      exchange_date TEXT NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      organizer_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'drawn', 'needs_attention')),
      draw_version INTEGER NOT NULL DEFAULT 0,
      last_draw_at TEXT,
      last_issue_reason TEXT,
      notes TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organizer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      exchange_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'participant' CHECK (role IN ('organizer', 'participant')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
      withdrawn_at TEXT,
      joined_at TEXT NOT NULL,
      UNIQUE (exchange_id, user_id),
      FOREIGN KEY (exchange_id) REFERENCES exchanges(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wishlists (
      id TEXT PRIMARY KEY,
      exchange_id TEXT NOT NULL,
      participant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      link TEXT,
      price_hint TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (exchange_id) REFERENCES exchanges(id) ON DELETE CASCADE,
      FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS restrictions (
      id TEXT PRIMARY KEY,
      exchange_id TEXT NOT NULL,
      giver_participant_id TEXT NOT NULL,
      receiver_participant_id TEXT NOT NULL,
      is_mutual INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      CHECK (giver_participant_id != receiver_participant_id),
      UNIQUE (exchange_id, giver_participant_id, receiver_participant_id),
      FOREIGN KEY (exchange_id) REFERENCES exchanges(id) ON DELETE CASCADE,
      FOREIGN KEY (giver_participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (receiver_participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      exchange_id TEXT NOT NULL,
      draw_version INTEGER NOT NULL,
      giver_participant_id TEXT NOT NULL,
      receiver_participant_id TEXT NOT NULL,
      assigned_at TEXT NOT NULL,
      CHECK (giver_participant_id != receiver_participant_id),
      UNIQUE (exchange_id, draw_version, giver_participant_id),
      UNIQUE (exchange_id, draw_version, receiver_participant_id),
      FOREIGN KEY (exchange_id) REFERENCES exchanges(id) ON DELETE CASCADE,
      FOREIGN KEY (giver_participant_id) REFERENCES participants(id) ON DELETE CASCADE,
      FOREIGN KEY (receiver_participant_id) REFERENCES participants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      exchange_id TEXT NOT NULL,
      participant_id TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (exchange_id) REFERENCES exchanges(id) ON DELETE CASCADE,
      FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS exchange_events (
      id TEXT PRIMARY KEY,
      exchange_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      draw_version INTEGER,
      affected_count INTEGER,
      created_at TEXT NOT NULL,
      FOREIGN KEY (exchange_id) REFERENCES exchanges(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_participants_exchange ON participants(exchange_id);
    CREATE INDEX IF NOT EXISTS idx_participants_user ON participants(user_id);
    CREATE INDEX IF NOT EXISTS idx_wishlists_participant ON wishlists(participant_id);
    CREATE INDEX IF NOT EXISTS idx_restrictions_exchange ON restrictions(exchange_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_exchange_ver ON assignments(exchange_id, draw_version);
    CREATE INDEX IF NOT EXISTS idx_notifications_participant ON notifications(participant_id);
    CREATE INDEX IF NOT EXISTS idx_events_exchange ON exchange_events(exchange_id);
  `);

  // Non-destructive migration for username-based authentication on existing databases.
  const userCols = new Set(
    (db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!userCols.has('username')) {
    db.exec(`ALTER TABLE users ADD COLUMN username TEXT`);
  }

  // Safely backfill username for any pre-existing accounts without losing data.
  const missingUsernames = db
    .prepare(`SELECT id, name, email FROM users WHERE username IS NULL OR TRIM(username) = ''`)
    .all() as Array<{ id: string; name: string; email: string }>;

  if (missingUsernames.length > 0) {
    const taken = new Set(
      (
        db
          .prepare(`SELECT LOWER(username) AS u FROM users WHERE username IS NOT NULL AND TRIM(username) != ''`)
          .all() as Array<{ u: string }>
      ).map((r) => r.u),
    );
    const updateUsername = db.prepare(`UPDATE users SET username = ? WHERE id = ?`);
    for (const row of missingUsernames) {
      const seedRaw = (row.email?.split('@')[0] || row.name || 'user').toLowerCase().replace(/[^a-z0-9._-]/g, '');
      let base = seedRaw.length >= 3 ? seedRaw.slice(0, 28) : `user${row.id.slice(0, 6)}`;
      let candidate = base;
      let suffix = 1;
      while (taken.has(candidate.toLowerCase())) {
        candidate = `${base.slice(0, 24)}${suffix}`;
        suffix += 1;
      }
      taken.add(candidate.toLowerCase());
      updateUsername.run(candidate, row.id);
    }
  }

  try {
    db.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users(LOWER(username)) WHERE username IS NOT NULL AND TRIM(username) != ''`,
    );
  } catch {
    // Runtime queries also enforce LOWER(username) uniqueness.
  }

  // Retain internal email uniqueness index if existing rows allow it.
  try {
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users(LOWER(email))`);
  } catch {
    // Existing legacy rows may contain conflicting case variants.
  }
}
