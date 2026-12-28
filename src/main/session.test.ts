import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isFuture } from '../shared/dates'
import { Session } from './session'

let a: string
let b: string
let open: Session[] = []
const mk = (dir: string): Session => { const s = new Session(dir, () => {}); open.push(s); return s }
beforeEach(() => {
  a = mkdtempSync(join(tmpdir(), 'mll-a-'))
  b = mkdtempSync(join(tmpdir(), 'mll-b-'))
})
afterEach(() => {
  open.forEach((s) => s.lock())
  open = []
  rmSync(a, { recursive: true, force: true })
  rmSync(b, { recursive: true, force: true })
})

const entry = { title: 'x', body: 'راز', format: 'rich' as const, entryDate: '2026-01-01', tags: [] as string[] }

describe('backup and restore', () => {
  it('restores an encrypted MLLBK3 backup as a separate new account and opens with its account password', async () => {
    const s1 = mk(a)
    await s1.create('BackupOwner', '#6b8f71', 'backup-acc-pass')
    s1.save(entry)
    writeFileSync(s1.settingsPath!, JSON.stringify({ theme: 'dark', font: 'sahel', fontSize: 20, idleMinutes: 10, reminder: '21:30' }))

    // Rejects short backup password and wrong account password when useAccountPassword is true.
    expect(await s1.backup('short')).toEqual({ ok: false, error: 'PASSWORD_TOO_SHORT' })
    expect(await s1.backup('wrong-acc-pass', true)).toEqual({ ok: false, error: 'WRONG_PASSWORD' })

    const bk = await s1.backup('separate-bk-pass')
    expect(bk.ok).toBe(true)
    const buf = (bk as { value: Buffer }).value
    s1.lock()

    const s2 = mk(b)
    await s2.create('Existing', '#5f84a8', 'existing-pass-1')
    s2.save({ ...entry, title: 'existing', body: 'موجود' })
    s2.lock()

    // Missing or wrong backup password fails without creating an account.
    expect(await s2.restoreAsNewAccount('Restored', '#c0875a', buf)).toEqual({ ok: false, error: 'WRONG_BACKUP_PASSWORD' })
    expect(await s2.restoreAsNewAccount('Restored', '#c0875a', buf, 'wrong-bk-pass')).toEqual({ ok: false, error: 'WRONG_BACKUP_PASSWORD' })
    expect(s2.status().accounts.map((x) => x.name)).toEqual(['Existing'])

    // Duplicate name rejected without touching existing accounts.
    expect(await s2.restoreAsNewAccount('Existing', '#c0875a', buf, 'separate-bk-pass')).toEqual({ ok: false, error: 'BAD_NAME' })
    expect(s2.status().accounts.map((x) => x.name)).toEqual(['Existing'])

    // Bad backup rejected without creating an account.
    expect(await s2.restoreAsNewAccount('Restored', '#c0875a', Buffer.from('garbage garbage'), 'separate-bk-pass')).toEqual({ ok: false, error: 'BAD_BACKUP' })
    expect(s2.status().accounts.map((x) => x.name)).toEqual(['Existing'])

    // Valid encrypted backup creates a brand-new account and preserves Existing.
    const r = await s2.restoreAsNewAccount('Restored', '#c0875a', buf, 'separate-bk-pass')
    expect(r.ok).toBe(true)
    expect(s2.status().accounts.map((x) => x.name)).toEqual(['Existing', 'Restored'])
    expect((await s2.unlock('backup-acc-pass')).ok).toBe(true)
    const restoredList = s2.list()
    expect(restoredList.ok && restoredList.value.map((e) => e.body)).toEqual(['راز'])
    expect(JSON.parse(readFileSync(s2.settingsPath!, 'utf8'))).toEqual({
      theme: 'dark', font: 'sahel', fontSize: 20, idleMinutes: 10, reminder: '21:30'
    })
    s2.lock()

    const existingId = s2.status().accounts[0].id
    s2.select(existingId)
    expect((await s2.unlock('existing-pass-1')).ok).toBe(true)
    const existingList = s2.list()
    expect(existingList.ok && existingList.value.map((e) => e.body)).toEqual(['موجود'])
  })

  it('keeps legacy MLLBK2 restoreBackup working in session layer', async () => {
    const s1 = mk(a)
    await s1.create('acc', '#6b8f71', 'password-one')
    const { packBackup } = await import('./backup')
    const dir1 = s1.accounts.dir(s1.status().activeId!)
    s1.lock()
    const raw = packBackup(readFileSync(join(dir1, 'vault.json')), readFileSync(join(dir1, 'journal.db')))

    const s2 = mk(b)
    await s2.create('acc', '#6b8f71', 'password-two')
    s2.lock()
    expect(s2.restoreBackup(raw).ok).toBe(true)
    expect(readdirSync(s2.accounts.dir(s2.status().activeId!)).some((f) => f.startsWith('journal.db.before-restore-'))).toBe(true)
    expect((await s2.unlock('password-two')).ok).toBe(false)
    expect((await s2.unlock('password-one')).ok).toBe(true)
  })

  it('refuses a bad file without touching current data', async () => {
    const s = mk(a)
    await s.create('acc', '#6b8f71', 'password-one')
    s.lock()
    const r = s.restoreBackup(Buffer.from('garbage garbage garbage'))
    expect(r).toEqual({ ok: false, error: 'BAD_BACKUP' })
    expect(existsSync(join(s.accounts.dir(s.status().activeId!), 'journal.db'))).toBe(true)
    expect((await s.unlock('password-one')).ok).toBe(true)
  })

  it('refuses backup while locked', async () => {
    expect(await mk(a).backup('password-one')).toEqual({ ok: false, error: 'LOCKED' })
  })
})

const C = '#6b8f71'
const ok = (r: { ok: boolean }): boolean => r.ok

describe('accounts', () => {
  it('keeps accounts separate: own password, own entries', async () => {
    const s = mk(a)
    await s.create('Ali', C, 'ali-password')
    s.save(entry)
    s.lock()
    await s.create('Sara', C, 'sara-password')
    const sara = s.list()
    expect(sara.ok && sara.value).toEqual([])
    s.lock()
    const [ali, sr] = s.status().accounts
    s.select(ali.id)
    expect(ok(await s.unlock('sara-password'))).toBe(false)
    expect(ok(await s.unlock('ali-password'))).toBe(true)
    const l = s.list()
    expect(l.ok && l.value).toHaveLength(1)
    s.select(sr.id)
    expect(s.list()).toEqual({ ok: false, error: 'LOCKED' }) // selecting another account closes the first
  })

  it('moves a pre-accounts install into the first account and keeps its password and entries', async () => {
    const old = mk(b)
    await old.create('tmp', C, 'old-password')
    old.save(entry)
    old.lock()
    const dir = old.accounts.dir(old.status().activeId!)
    // Rebuild the old single-user layout: files directly in the data root.
    for (const f of ['vault.json', 'journal.db']) writeFileSync(join(a, f), readFileSync(join(dir, f)))
    const s = mk(a)
    expect(s.status().legacy).toBe(true)
    const r = s.adoptLegacy('من', C)
    expect(r.ok).toBe(true)
    expect(s.status().legacy).toBe(false)
    expect(ok(await s.unlock('old-password'))).toBe(true)
    const l = s.list()
    expect(l.ok && l.value.map((e) => e.body)).toEqual(['راز'])
  })

  it('changes the password only when the old one is right', async () => {
    const s = mk(a)
    await s.create('Ali', C, 'password-one')
    expect(await s.changePassword('wrong-wrong', 'password-two')).toEqual({ ok: false, error: 'WRONG_PASSWORD' })
    expect(ok(await s.changePassword('password-one', 'password-two'))).toBe(true)
    s.lock()
    expect(ok(await s.unlock('password-one'))).toBe(false)
    expect(ok(await s.unlock('password-two'))).toBe(true)
  })

  it('deletes an account only with its password, and leaves the others', async () => {
    const s = mk(a)
    await s.create('Ali', C, 'ali-password')
    s.lock()
    await s.create('Sara', C, 'sara-password')
    expect(await s.deleteAccount('nope-nope-nope')).toEqual({ ok: false, error: 'WRONG_PASSWORD' })
    expect(s.status().accounts).toHaveLength(2)
    expect(ok(await s.deleteAccount('sara-password'))).toBe(true)
    expect(s.status().accounts.map((x) => x.name)).toEqual(['Ali'])
    expect(s.status().unlocked).toBe(false)
  })

  it('rolls back the account when creation fails (short password)', async () => {
    const s = mk(a)
    expect(await s.create('Ali', C, 'short')).toEqual({ ok: false, error: 'PASSWORD_TOO_SHORT' })
    expect(s.status().accounts).toEqual([])
  })

  it('does not save entries dated in the future', async () => {
    const s = mk(a)
    await s.create('Ali', C, 'password-one')
    expect(s.save({ ...entry, entryDate: '2999-01-01' })).toEqual({ ok: false, error: 'FUTURE_DATE' })
    expect(s.save({ ...entry, entryDate: 'not-a-date' })).toEqual({ ok: false, error: 'FUTURE_DATE' })
    expect(s.save({ ...entry, entryDate: '2020-01-01' }).ok).toBe(true)
  })

  it('isFuture compares plain dates', () => {
    expect(isFuture('2026-05-02', '2026-05-01')).toBe(true)
    expect(isFuture('2026-05-01', '2026-05-01')).toBe(false)
    expect(isFuture('2025-12-31', '2026-01-01')).toBe(false)
  })

  it('validates monthly and yearly period entries in Session.save', async () => {
    const s = mk(a)
    await s.create('Ali', C, 'password-one')
    expect(s.save({ ...entry, scope: 'month', periodKey: 'jalali:1405-10' }).ok).toBe(true)
    expect(s.save({ ...entry, scope: 'year', periodKey: 'jalali:1405' }).ok).toBe(true)
    expect(s.save({ ...entry, scope: 'month', periodKey: 'jalali:1499-01' })).toEqual({ ok: false, error: 'FUTURE_DATE' })
    expect(s.save({ ...entry, scope: 'year', periodKey: 'gregorian:2999' })).toEqual({ ok: false, error: 'FUTURE_DATE' })
    expect(s.save({ ...entry, scope: 'month', periodKey: 'invalid' })).toEqual({ ok: false, error: 'FUTURE_DATE' })
  })
})
