import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { existsSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

/** Append-only list: never edit a shipped migration, add a new one. */
export const MIGRATIONS = [
  `CREATE TABLE projects (
     id TEXT PRIMARY KEY, dir TEXT NOT NULL UNIQUE, status TEXT NOT NULL, data TEXT NOT NULL,
     createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
   CREATE TABLE assets (
     id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     name TEXT NOT NULL, kind TEXT NOT NULL, relPath TEXT NOT NULL, sourcePath TEXT NOT NULL,
     size INTEGER NOT NULL, width INTEGER, height INTEGER, duration REAL, fingerprint TEXT NOT NULL,
     favourite INTEGER NOT NULL DEFAULT 0, licence TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL);
   CREATE INDEX assets_project ON assets(projectId);
   CREATE TABLE markers (
     id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     time REAL NOT NULL, label TEXT NOT NULL);
   CREATE TABLE sessions (
     id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     agent TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL, role TEXT NOT NULL, prompt TEXT NOT NULL,
     status TEXT NOT NULL, startedAt TEXT NOT NULL, durationMs INTEGER NOT NULL DEFAULT 0,
     beforeSha TEXT, afterSha TEXT, nativeId TEXT);
   CREATE TABLE events (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     sessionId TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, data TEXT NOT NULL);
   CREATE INDEX events_session ON events(sessionId);
   CREATE TABLE renders (
     id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     status TEXT NOT NULL, data TEXT NOT NULL, createdAt TEXT NOT NULL);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE presets (id TEXT PRIMARY KEY, title TEXT NOT NULL, text TEXT NOT NULL);
   CREATE TABLE allowed_tools (projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     rule TEXT NOT NULL, PRIMARY KEY (projectId, rule));`,
  // Phase 2: editors (one per signed-in account), asset tags and collections, QA.
  `CREATE TABLE editors (
     id TEXT PRIMARY KEY, provider TEXT NOT NULL, name TEXT NOT NULL, managed INTEGER NOT NULL,
     model TEXT NOT NULL DEFAULT '', effort TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'editor',
     createdAt TEXT NOT NULL);
   ALTER TABLE sessions ADD COLUMN editorId TEXT;
   ALTER TABLE assets ADD COLUMN tags TEXT NOT NULL DEFAULT '';
   CREATE TABLE collections (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL);
   CREATE TABLE collection_items (
     collectionId TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
     assetId TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE, PRIMARY KEY (collectionId, assetId));
   CREATE TABLE qa_manual (
     projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, item TEXT NOT NULL,
     status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', updatedAt TEXT NOT NULL, PRIMARY KEY (projectId, item));
   CREATE TABLE qa_signoff (
     projectId TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, at TEXT NOT NULL, version TEXT);`,
  // Phase 3: business records. One table: each kind is validated by its schema in shared/business.ts.
  // Money and time records keep their project and client ids when those are deleted, so history stays.
  `CREATE TABLE records (
     kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, clientId TEXT NOT NULL DEFAULT '',
     projectId TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, PRIMARY KEY (kind, id));
   CREATE INDEX records_client ON records(clientId);
   CREATE INDEX records_project ON records(projectId);`,
  // Plan limits per editor, as last seen (fractions and reset times as JSON).
  `CREATE TABLE editor_usage (
     editorId TEXT PRIMARY KEY REFERENCES editors(id) ON DELETE CASCADE, data TEXT NOT NULL, checkedAt TEXT NOT NULL, source TEXT NOT NULL);`,
  // One app-wide asset library. Files live in the library folder; this keeps what the folder cannot (tags, favourites, sizes).
  `CREATE TABLE library_items (
     id TEXT PRIMARY KEY, relPath TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL, category TEXT NOT NULL,
     categorySet INTEGER NOT NULL DEFAULT 0, size INTEGER NOT NULL, mtime REAL NOT NULL DEFAULT 0,
     width INTEGER, height INTEGER, duration REAL, fingerprint TEXT NOT NULL, probed INTEGER NOT NULL DEFAULT 0,
     favourite INTEGER NOT NULL DEFAULT 0, tags TEXT NOT NULL DEFAULT '', licence TEXT NOT NULL DEFAULT '',
     sourcePath TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL);
   CREATE INDEX library_fingerprint ON library_items(fingerprint);`,
  // W5: deleting a business record moves it to a bin for 30 days. binNote keeps what restoring needs.
  `ALTER TABLE records ADD COLUMN deletedAt TEXT;
   ALTER TABLE records ADD COLUMN binNote TEXT NOT NULL DEFAULT '';
   CREATE INDEX records_deleted ON records(deletedAt);`,
  // Business tools can be switched off, and are off in a new install. Data from before this keeps them on, and keeps
  // the name that used to be the default. A new database is still empty here, so nothing is written for it.
  `CREATE TEMP TABLE existing AS SELECT 1 WHERE EXISTS(SELECT 1 FROM projects) OR EXISTS(SELECT 1 FROM records)
     OR EXISTS(SELECT 1 FROM editors) OR EXISTS(SELECT 1 FROM settings);
   INSERT OR IGNORE INTO settings(key, value) SELECT 'businessTools', 'true' FROM existing;
   INSERT OR IGNORE INTO settings(key, value) SELECT 'businessName', '"Made by Ollie"' FROM existing;
   INSERT OR IGNORE INTO settings(key, value) SELECT 'nameAsked', 'true' FROM existing;
   DROP TABLE existing;`
]

type Row = Record<string, unknown>

export class Database {
  readonly sql: DatabaseSync
  constructor(path: string) {
    this.sql = new DatabaseSync(path)
    this.sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;')
    this.migrate()
  }
  private migrate(): void {
    const version = Number((this.sql.prepare('PRAGMA user_version').get() as Row).user_version)
    if (version > MIGRATIONS.length) {
      throw new Error('This database was created by a newer version of Made Studio.')
    }
    for (let i = version; i < MIGRATIONS.length; i++) {
      this.sql.exec('BEGIN')
      try {
        this.sql.exec(MIGRATIONS[i])
        this.sql.exec(`PRAGMA user_version = ${i + 1}`)
        this.sql.exec('COMMIT')
      } catch (error) {
        this.sql.exec('ROLLBACK')
        throw error
      }
    }
  }
  all<T = Row>(query: string, ...params: SQLInputValue[]): T[] {
    return this.sql.prepare(query).all(...params) as T[]
  }
  get<T = Row>(query: string, ...params: SQLInputValue[]): T | undefined {
    return this.sql.prepare(query).get(...params) as T | undefined
  }
  run(query: string, ...params: SQLInputValue[]): void {
    this.sql.prepare(query).run(...params)
  }
  /** One consistent snapshot per day (or on request), keeping the newest `keep`. */
  backup(dir: string, keep = 7, now = false): void {
    const stamp = new Date().toISOString()
    const target = join(dir, now ? `made-studio-${stamp.slice(0, 10)}-${stamp.slice(11, 19).replaceAll(':', '')}.db` : `made-studio-${stamp.slice(0, 10)}.db`)
    if (existsSync(target)) return
    this.sql.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`)
    const old = readdirSync(dir).filter((f) => f.endsWith('.db')).sort().slice(0, -keep)
    for (const file of old) unlinkSync(join(dir, file))
  }
}
