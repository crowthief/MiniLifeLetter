import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync } from 'node:fs'
import Database from 'better-sqlite3-multiple-ciphers'
import type { Entry, EntryInput, EntryScope } from '../shared/types'
import { isValidPeriodKey } from '../shared/periods'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'rich' CHECK (format IN ('rich','markdown')),
  entry_date TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'day' CHECK (scope IN ('day','month','year')),
  period_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(entry_date);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS entry_tags (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  PRIMARY KEY (entry_id, tag)
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL
);
`

export const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

interface Row {
  id: string; title: string; body: string; format: 'rich' | 'markdown'
  entry_date: string; scope: EntryScope; period_key: string | null
  created_at: number; updated_at: number; deleted_at: number | null
}

const toEntry = (r: Row, tags: string[]): Entry => ({
  id: r.id, title: r.title, body: r.body, format: r.format, entryDate: r.entry_date,
  scope: r.scope ?? 'day', periodKey: r.period_key ?? null,
  createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, tags
})

const cleanTags = (tags: string[]): string[] =>
  [...new Set(tags.map((t) => t.trim().replace(/^#/, '')).filter(Boolean))]

export class JournalDb {
  private db: Database.Database

  constructor(path: string, keyHex: string) {
    this.db = this.openEncrypted(path, keyHex)
    try {
      this.db.pragma('journal_mode = WAL')
      this.db.pragma('foreign_keys = ON')
      this.db.exec(SCHEMA)
      this.ensurePeriodColumns()
      this.dropMood(path)
    } catch (e) {
      this.db.close()
      throw e
    }
  }

  /**
   * Opens new databases in standard SQLCipher v4 format (`legacy=4`) so Rust (`rusqlite`) can read them directly.
   * Falls back to `legacy=0` (better-sqlite3-multiple-ciphers' previous default) when opening older v1.0 files.
   */
  private openEncrypted(path: string, keyHex: string): Database.Database {
    const isExisting = existsSync(path)
    const tryOpen = (legacy4: boolean): Database.Database => {
      const db = new Database(path)
      try {
        db.pragma(`cipher='sqlcipher'`)
        if (legacy4) db.pragma('legacy=4')
        db.pragma(`key="x'${keyHex}'"`)
        // Fails here if the key is wrong or the cipher format does not match.
        db.prepare('SELECT count(*) FROM sqlite_master').get()
        return db
      } catch (e) {
        db.close()
        throw e
      }
    }
    try {
      return tryOpen(true)
    } catch (e) {
      if (!isExisting) throw e
      return tryOpen(false)
    }
  }

  /**
   * Mood was removed from the app. Older databases still carry the column: copy the whole file once,
   * then drop it. A failure here must never stop the journal from opening: the column is nullable, so
   * leaving it in place is harmless and the next open tries again.
   */
  private ensurePeriodColumns(): void {
    const cols = this.db.pragma('table_info(entries)') as { name: string }[]
    if (!cols.some((c) => c.name === 'scope')) {
      this.db.exec(`ALTER TABLE entries ADD COLUMN scope TEXT NOT NULL DEFAULT 'day' CHECK (scope IN ('day','month','year'))`)
    }
    if (!cols.some((c) => c.name === 'period_key')) {
      this.db.exec('ALTER TABLE entries ADD COLUMN period_key TEXT')
    }
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_entries_scope ON entries(scope);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_entries_period
        ON entries(scope, period_key) WHERE scope != 'day' AND deleted_at IS NULL;
    `)
  }

  private dropMood(path: string): void {
    try {
      const cols = this.db.pragma('table_info(entries)') as { name: string }[]
      if (!cols.some((c) => c.name === 'mood')) return
      const copy = `${path}.before-mood-removal`
      if (!existsSync(copy)) {
        this.db.pragma('wal_checkpoint(TRUNCATE)') // fold the WAL in so the file alone is complete
        copyFileSync(path, copy)
      }
      this.db.exec('ALTER TABLE entries DROP COLUMN mood')
    } catch {
      // see above
    }
  }

  /** Rows plus their tags in two queries total. One query per entry made the list slow for big journals. */
  private query(where: string, order: string): Entry[] {
    const rows = this.db.prepare(`SELECT * FROM entries WHERE ${where} ORDER BY ${order}`).all() as Row[]
    const tags = new Map<string, string[]>()
    const all = this.db.prepare(
      `SELECT entry_id, tag FROM entry_tags WHERE entry_id IN (SELECT id FROM entries WHERE ${where}) ORDER BY tag`
    ).all() as { entry_id: string; tag: string }[]
    for (const t of all) tags.set(t.entry_id, [...(tags.get(t.entry_id) ?? []), t.tag])
    return rows.map((r) => toEntry(r, tags.get(r.id) ?? []))
  }

  list(): Entry[] {
    return this.query('deleted_at IS NULL', 'entry_date DESC, created_at DESC')
  }

  listTrash(): Entry[] {
    return this.query('deleted_at IS NOT NULL', 'deleted_at DESC')
  }

  save(input: EntryInput): Entry {
    const now = Date.now()
    const scope: EntryScope = input.scope ?? 'day'
    const periodKey = scope === 'day' ? null : (input.periodKey ?? null)
    if (scope !== 'day' && !isValidPeriodKey(scope, periodKey)) {
      throw new Error('FUTURE_DATE')
    }
    const tags = cleanTags(input.tags)
    let id = input.id
    this.db.transaction(() => {
      if (!id && scope !== 'day' && periodKey) {
        const existing = this.db
          .prepare('SELECT id FROM entries WHERE scope = ? AND period_key = ? AND deleted_at IS NULL')
          .get(scope, periodKey) as { id: string } | undefined
        if (existing) id = existing.id
      }
      const entryId = id ?? randomUUID()
      id = entryId
      this.db
        .prepare(
          `INSERT INTO entries (id, title, body, format, entry_date, scope, period_key, created_at, updated_at)
           VALUES (@id, @title, @body, @format, @entryDate, @scope, @periodKey, @now, @now)
           ON CONFLICT(id) DO UPDATE SET title=@title, body=@body, format=@format,
             entry_date=@entryDate, scope=@scope, period_key=@periodKey, updated_at=@now`
        )
        .run({
          id: entryId, title: input.title, body: input.body, format: input.format,
          entryDate: input.entryDate, scope, periodKey, now
        })
      this.db.prepare('DELETE FROM entry_tags WHERE entry_id = ?').run(entryId)
      const ins = this.db.prepare('INSERT INTO entry_tags (entry_id, tag) VALUES (?, ?)')
      for (const t of tags) ins.run(entryId, t)
    })()
    return toEntry(this.db.prepare('SELECT * FROM entries WHERE id = ?').get(id!) as Row, tags.sort())
  }

  trash(id: string): void {
    this.db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(Date.now(), id)
  }

  restore(id: string): void {
    const row = this.db
      .prepare('SELECT scope, period_key FROM entries WHERE id = ?')
      .get(id) as { scope: EntryScope; period_key: string | null } | undefined
    if (row && row.scope !== 'day' && row.period_key) {
      const clash = this.db
        .prepare('SELECT 1 FROM entries WHERE scope = ? AND period_key = ? AND deleted_at IS NULL AND id != ?')
        .get(row.scope, row.period_key, id)
      if (clash) throw new Error('PERIOD_EXISTS')
    }
    this.db.prepare('UPDATE entries SET deleted_at = NULL WHERE id = ?').run(id)
  }

  deleteForever(id: string): void {
    this.db.prepare('DELETE FROM entries WHERE id = ? AND deleted_at IS NOT NULL').run(id)
  }

  addImage(entryId: string, mime: string, data: Buffer): string {
    if (!IMAGE_MIMES.includes(mime) || data.length === 0 || data.length > MAX_IMAGE_BYTES) {
      throw new Error('BAD_IMAGE')
    }
    const id = randomUUID()
    this.db.prepare('INSERT INTO attachments (id, entry_id, mime, data) VALUES (?, ?, ?, ?)').run(id, entryId, mime, data)
    return id
  }

  getImage(id: string): { mime: string; data: Buffer } | undefined {
    return this.db.prepare('SELECT mime, data FROM attachments WHERE id = ?').get(id) as
      { mime: string; data: Buffer } | undefined
  }

  purgeTrash(olderThanMs = 30 * 24 * 3600 * 1000): void {
    this.db.prepare('DELETE FROM entries WHERE deleted_at IS NOT NULL AND deleted_at < ?').run(Date.now() - olderThanMs)
  }

  /** Flushes the WAL into journal.db so the file alone is a complete copy. */
  checkpoint(): void {
    this.db.pragma('wal_checkpoint(TRUNCATE)')
  }

  close(): void {
    this.db.close()
  }
}
