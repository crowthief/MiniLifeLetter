export type EntryFormat = 'rich' | 'markdown'
export type EntryScope = 'day' | 'month' | 'year'
export type CalKind = 'jalali' | 'gregorian'

export interface Entry {
  id: string
  title: string
  body: string
  format: EntryFormat
  entryDate: string // YYYY-MM-DD (Gregorian; for month/year entries, first day of that period)
  scope: EntryScope
  periodKey: string | null // e.g. 'jalali:1405-10' | 'gregorian:2026-12' | 'jalali:1405' | null for day
  createdAt: number
  updatedAt: number
  deletedAt: number | null
  tags: string[]
}

export interface EntryInput {
  id?: string
  title: string
  body: string
  format: EntryFormat
  entryDate: string
  scope?: EntryScope
  periodKey?: string | null
  tags: string[]
}

export type AuthError =
  | 'PASSWORD_TOO_SHORT'
  | 'WRONG_PASSWORD'
  | 'WRONG_RECOVERY_PHRASE'
  | 'INVALID_RECOVERY_PHRASE'
  | 'VAULT_EXISTS'
  | 'LOCKED'
  | 'BAD_IMAGE'
  | 'BAD_BACKUP'
  | 'WRONG_BACKUP_PASSWORD'
  | 'BAD_NAME'
  | 'NO_ACCOUNT'
  | 'FUTURE_DATE'
  | 'PERIOD_EXISTS'
  | 'IO_ERROR'
  | 'UNKNOWN'

export type Result<T> = { ok: true; value: T } | { ok: false; error: AuthError }

export interface BackupPreview {
  token: string
  format: 1 | 2 | 3
  /** True for encrypted MLLBK3 files before the backup password has been verified. */
  locked: boolean
  createdAt: string | null
  entryCount: number | null
  hasSettings: boolean
  byteLength: number
}

export const ACCOUNT_COLORS = ['#6b8f71', '#c0875a', '#5f84a8', '#a8678a', '#b5594f', '#8a7fb0']

export interface AccountInfo {
  id: string
  name: string
  color: string // #rrggbb
}

export interface Status {
  accounts: AccountInfo[]
  /** True when data from before accounts existed is waiting to become the first account. */
  legacy: boolean
  unlocked: boolean
  activeId: string | null
}

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  font: 'vazirmatn' | 'sahel' | 'system'
  fontSize: number // px, 14..24
  idleMinutes: number // 1..120
  reminder: string // 'HH:MM' or '' for off
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system', font: 'vazirmatn', fontSize: 17, idleMinutes: 5, reminder: ''
}

export interface Api {
  /** Native save dialog + password-encrypted MLLBK3 backup file. `true` = saved, `false` = user cancelled. */
  backup(opts: { password: string; useAccountPassword?: boolean }): Promise<Result<boolean>>
  /** Native open dialog + backup validation/header inspection. `null` = user cancelled. Login screen only. */
  pickRestore(): Promise<Result<BackupPreview | null>>
  /** Verifies the backup password for an encrypted MLLBK3 file and returns unlocked metadata. */
  unlockBackup(token: string, password: string): Promise<Result<BackupPreview>>
  /** Creates a brand-new account from the previously picked & verified backup identified by token. */
  confirmRestoreAsAccount(token: string, name: string, color: string): Promise<Result<AccountInfo>>
  /** Native save dialog + PDF of the given HTML. */
  exportPdf(html: string): Promise<Result<boolean>>
  /** Native save dialog + plain Markdown export of all entries. */
  exportMarkdown(content: string): Promise<Result<boolean>>
  getSettings(): Promise<Settings>
  setSettings(s: Settings): Promise<Settings>
  status(): Promise<Status>
  /** Points the app at one account (for its login). Loads that account's settings. */
  selectAccount(id: string): Promise<Result<null>>
  createAccount(name: string, color: string, password: string): Promise<Result<{ recoveryPhrase: string }>>
  /** Moves the pre-accounts data into a first account. Its password stays the same. */
  adoptLegacy(name: string, color: string): Promise<Result<AccountInfo>>
  /** Permanently deletes the open account after re-checking its password. */
  deleteAccount(password: string): Promise<Result<null>>
  changePassword(oldPassword: string, newPassword: string): Promise<Result<null>>
  unlock(password: string): Promise<Result<null>>
  unlockWithRecovery(phrase: string, newPassword: string): Promise<Result<null>>
  lock(): Promise<void>
  listEntries(): Promise<Result<Entry[]>>
  saveEntry(input: EntryInput): Promise<Result<Entry>>
  trashEntry(id: string): Promise<Result<null>>
  listTrash(): Promise<Result<Entry[]>>
  restoreEntry(id: string): Promise<Result<null>>
  deleteForever(id: string): Promise<Result<null>>
  /** Stores an image encrypted in the DB and returns its `mll://a/<id>` URL. */
  addImage(entryId: string, mime: string, data: Uint8Array): Promise<Result<string>>
  onLocked(cb: () => void): () => void
}
