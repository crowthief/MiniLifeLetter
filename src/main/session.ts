import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decryptBackup, isEncryptedBackup, packEncryptedBackup, unpackBackup } from './backup'
import { isFuture } from '../shared/dates'
import { isFuturePeriod, isValidPeriodKey, periodStartIso } from '../shared/periods'
import { Accounts } from './accounts'
import { dbKeyHex } from './crypto'
import { JournalDb } from './db'
import { loadSettings, sanitize } from './settings'
import {
  MIN_PASSWORD_LENGTH, createVault, setPassword, unlockWithPassword, unlockWithRecovery
} from './vault'
import type { AccountInfo, AuthError, EntryInput, Result, Status } from '../shared/types'

const KNOWN: AuthError[] = [
  'PASSWORD_TOO_SHORT', 'WRONG_PASSWORD', 'WRONG_RECOVERY_PHRASE', 'INVALID_RECOVERY_PHRASE',
  'VAULT_EXISTS', 'BAD_BACKUP', 'WRONG_BACKUP_PASSWORD', 'BAD_IMAGE', 'BAD_NAME', 'NO_ACCOUNT',
  'FUTURE_DATE', 'PERIOD_EXISTS', 'LOCKED', 'IO_ERROR'
]
const OK = { ok: true, value: null } as const

function fail(e: unknown): { ok: false; error: AuthError } {
  const m = e instanceof Error ? e.message : ''
  return { ok: false, error: (KNOWN as string[]).includes(m) ? (m as AuthError) : 'UNKNOWN' }
}

/** Holds the unlocked database. The master key never leaves this module. */
export class Session {
  private db: JournalDb | null = null
  private activeId: string | null = null
  readonly accounts: Accounts

  constructor(root: string, private onLock: () => void) {
    this.accounts = new Accounts(root)
  }

  // Each account has its own key file, database and settings in its own folder.
  private get dir(): string {
    if (!this.activeId) throw new Error('NO_ACCOUNT')
    return this.accounts.dir(this.activeId)
  }
  private get vaultPath(): string { return join(this.dir, 'vault.json') }
  private get dbPath(): string { return join(this.dir, 'journal.db') }
  /** Settings file of the selected account, or null on the login screen (no account chosen yet). */
  get settingsPath(): string | null {
    try {
      return this.activeId ? join(this.dir, 'settings.json') : null
    } catch {
      return null
    }
  }

  status(): Status {
    return {
      accounts: this.accounts.list(), legacy: this.accounts.hasLegacy(),
      unlocked: this.db !== null, activeId: this.activeId
    }
  }

  /** Picks the account the next login is for. Closes any open database. */
  select(id: string): Result<null> {
    try {
      this.accounts.dir(id) // throws NO_ACCOUNT for unknown or malformed ids
      this.close()
      this.activeId = id
      this.accounts.setLast(id)
      return OK
    } catch (e) {
      return fail(e)
    }
  }

  async create(name: string, color: string, password: string): Promise<Result<{ recoveryPhrase: string }>> {
    let info: AccountInfo | null = null
    try {
      if (password.length < MIN_PASSWORD_LENGTH) throw new Error('PASSWORD_TOO_SHORT')
      this.close()
      info = this.accounts.create(name, color)
      this.activeId = info.id
      const { master, recoveryPhrase } = await createVault(this.vaultPath, password)
      this.open(master)
      master.fill(0)
      return { ok: true, value: { recoveryPhrase } }
    } catch (e) {
      if (info) {
        this.close()
        this.accounts.remove(info.id)
        this.activeId = null
      }
      return fail(e)
    }
  }

  async unlock(password: string): Promise<Result<null>> {
    try {
      const master = await unlockWithPassword(this.vaultPath, password)
      this.open(master)
      master.fill(0)
      return OK
    } catch (e) {
      return fail(e)
    }
  }

  async recover(phrase: string, newPassword: string): Promise<Result<null>> {
    try {
      const master = unlockWithRecovery(this.vaultPath, phrase)
      await setPassword(this.vaultPath, master, newPassword)
      this.open(master)
      master.fill(0)
      return { ok: true, value: null }
    } catch (e) {
      return fail(e)
    }
  }

  private open(master: Buffer): void {
    this.db?.close()
    this.db = new JournalDb(this.dbPath, dbKeyHex(master))
    this.db.purgeTrash()
  }

  private close(): void {
    this.db?.close()
    this.db = null
  }

  lock(): void {
    if (!this.db) return
    this.close()
    this.onLock()
  }

  /** Moves pre-accounts data into the first account. The password stays the same. */
  adoptLegacy(name: string, color: string): Result<AccountInfo> {
    try {
      this.close()
      const info = this.accounts.adoptLegacy(name, color)
      this.activeId = info.id
      return { ok: true, value: info }
    } catch (e) {
      return fail(e)
    }
  }

  async changePassword(oldPassword: string, newPassword: string): Promise<Result<null>> {
    try {
      if (!this.db) throw new Error('LOCKED')
      if (newPassword.length < MIN_PASSWORD_LENGTH) throw new Error('PASSWORD_TOO_SHORT')
      const master = await unlockWithPassword(this.vaultPath, oldPassword)
      await setPassword(this.vaultPath, master, newPassword)
      master.fill(0)
      return OK
    } catch (e) {
      return fail(e)
    }
  }

  /** Deletes the open account for good, after its password is checked again. */
  async deleteAccount(password: string): Promise<Result<null>> {
    try {
      if (!this.db || !this.activeId) throw new Error('LOCKED')
      const id = this.activeId
      ;(await unlockWithPassword(this.vaultPath, password)).fill(0)
      this.close()
      this.activeId = null
      this.accounts.remove(id)
      this.onLock()
      return OK
    } catch (e) {
      return fail(e)
    }
  }

  withDb<T>(fn: (db: JournalDb) => T): Result<T> {
    if (!this.db) return { ok: false, error: 'LOCKED' }
    try {
      return { ok: true, value: fn(this.db) }
    } catch (e) {
      return fail(e)
    }
  }

  async backup(password: string, useAccountPassword = false): Promise<Result<Buffer>> {
    if (!this.db) return { ok: false, error: 'LOCKED' }
    if (password.length < MIN_PASSWORD_LENGTH) return { ok: false, error: 'PASSWORD_TOO_SHORT' }
    if (useAccountPassword) {
      try {
        ;(await unlockWithPassword(this.vaultPath, password)).fill(0)
      } catch (e) {
        return fail(e)
      }
    }
    const r = this.withDb((d) => {
      d.checkpoint()
      return d.list().length
    })
    if (!r.ok) return r
    try {
      const settingsPath = this.settingsPath
      const settings = settingsPath && existsSync(settingsPath) ? loadSettings(settingsPath) : undefined
      const value = await packEncryptedBackup(readFileSync(this.vaultPath), readFileSync(this.dbPath), password, {
        entryCount: r.value,
        settings
      })
      return { ok: true, value }
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      return m === 'PASSWORD_TOO_SHORT' ? fail(e) : { ok: false, error: 'IO_ERROR' }
    }
  }

  /**
   * Validates first, stages temp files, moves current files aside (never deletes them),
   * and installs the backup atomically with automatic rollback if any filesystem step fails.
   */
  restoreBackup(file: Buffer): Result<null> {
    let unpacked: ReturnType<typeof unpackBackup>
    try {
      unpacked = unpackBackup(file)
    } catch (e) {
      return fail(e)
    }
    let vaultPath: string
    let dbPath: string
    let settingsPath: string
    try {
      vaultPath = this.vaultPath
      dbPath = this.dbPath
      settingsPath = join(this.dir, 'settings.json')
    } catch (e) {
      return fail(e)
    }

    this.lock()
    const stamp = `.before-restore-${Date.now()}`
    const staged: Array<{ tmp: string; target: string }> = [
      { tmp: `${vaultPath}.restore-tmp`, target: vaultPath },
      { tmp: `${dbPath}.restore-tmp`, target: dbPath }
    ]
    const toBackup = [vaultPath, dbPath, dbPath + '-wal', dbPath + '-shm']
    if (unpacked.settings) {
      staged.push({ tmp: `${settingsPath}.restore-tmp`, target: settingsPath })
      toBackup.push(settingsPath)
    }

    const moved: Array<{ orig: string; backup: string }> = []
    const installed: string[] = []
    try {
      // Write new files to temp paths first so failures happen before touching live files.
      writeFileSync(staged[0].tmp, unpacked.vault, { mode: 0o600 })
      writeFileSync(staged[1].tmp, unpacked.db)
      if (unpacked.settings) {
        writeFileSync(staged[2].tmp, JSON.stringify(sanitize(unpacked.settings)))
      }
      for (const f of toBackup) {
        if (existsSync(f)) {
          const bkp = f + stamp
          renameSync(f, bkp)
          moved.push({ orig: f, backup: bkp })
        }
      }
      for (const s of staged) {
        renameSync(s.tmp, s.target)
        installed.push(s.target)
      }
      return { ok: true, value: null }
    } catch {
      // Roll back staged/installed files and restore every moved original file.
      for (const s of staged) {
        if (existsSync(s.tmp)) try { unlinkSync(s.tmp) } catch { /* ignore */ }
      }
      for (const t of installed) {
        if (existsSync(t)) try { unlinkSync(t) } catch { /* ignore */ }
      }
      for (const m of moved.reverse()) {
        if (existsSync(m.backup)) try { renameSync(m.backup, m.orig) } catch { /* ignore */ }
      }
      return { ok: false, error: 'IO_ERROR' }
    }
  }

  /**
   * Validates/decrypts the backup first, creates a separate new account folder, and installs
   * vault/db/optional settings there without touching any existing account.
   */
  async restoreAsNewAccount(name: string, color: string, file: Buffer, backupPassword?: string): Promise<Result<AccountInfo>> {
    let unpacked: ReturnType<typeof unpackBackup>
    try {
      if (isEncryptedBackup(file)) {
        if (!backupPassword) return { ok: false, error: 'WRONG_BACKUP_PASSWORD' }
        unpacked = await decryptBackup(file, backupPassword)
      } else {
        unpacked = unpackBackup(file)
      }
    } catch (e) {
      return fail(e)
    }
    let info: AccountInfo | null = null
    try {
      this.close()
      info = this.accounts.create(name, color)
      const dir = this.accounts.dir(info.id)
      writeFileSync(join(dir, 'vault.json'), unpacked.vault, { mode: 0o600 })
      writeFileSync(join(dir, 'journal.db'), unpacked.db)
      if (unpacked.settings) {
        writeFileSync(join(dir, 'settings.json'), JSON.stringify(sanitize(unpacked.settings)))
      }
      this.activeId = info.id
      return { ok: true, value: info }
    } catch (e) {
      if (info) {
        try { this.accounts.remove(info.id) } catch { /* ignore */ }
        this.activeId = null
      }
      const m = e instanceof Error ? e.message : ''
      return m === 'BAD_NAME' ? fail(e) : { ok: false, error: 'IO_ERROR' }
    }
  }

  save(input: EntryInput) {
    const scope = input.scope ?? 'day'
    if (scope === 'month' || scope === 'year') {
      if (!isValidPeriodKey(scope, input.periodKey) || isFuturePeriod(scope, input.periodKey)) {
        return { ok: false, error: 'FUTURE_DATE' } as const
      }
      const startIso = periodStartIso(scope, input.periodKey)
      if (!startIso || isFuture(startIso)) {
        return { ok: false, error: 'FUTURE_DATE' } as const
      }
      return this.withDb((d) => d.save({ ...input, scope, periodKey: input.periodKey, entryDate: startIso }))
    }
    if (isFuture(input.entryDate)) return { ok: false, error: 'FUTURE_DATE' } as const
    return this.withDb((d) => d.save({ ...input, scope: 'day', periodKey: null }))
  }
  list() {
    return this.withDb((d) => d.list())
  }
  trash(id: string) {
    return this.withDb((d) => (d.trash(id), null))
  }
  listTrash() {
    return this.withDb((d) => d.listTrash())
  }
  restore(id: string) {
    return this.withDb((d) => (d.restore(id), null))
  }
  deleteForever(id: string) {
    return this.withDb((d) => (d.deleteForever(id), null))
  }
  addImage(entryId: string, mime: string, data: Uint8Array): Result<string> {
    const r = this.withDb((d) => d.addImage(entryId, mime, Buffer.from(data)))
    if (!r.ok) return r
    return { ok: true, value: `mll://a/${r.value}` }
  }
  image(id: string) {
    return this.db?.getImage(id)
  }
}
