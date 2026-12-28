import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/types'
import { inspectBackup, packBackup, packBackupV1, unpackBackup } from './backup'

const wrapped = { iv: '00112233445566778899aabb', ct: 'deadbeef', tag: '00112233445566778899aabbccddeeff' }

const vault = (kdf: object = {}, overrides: object = {}): Buffer =>
  Buffer.from(JSON.stringify({
    version: 1,
    kdf: { salt: '0123456789abcdef', iterations: 3, memoryKiB: 65536, parallelism: 1, ...kdf },
    byPassword: wrapped,
    byRecovery: wrapped,
    ...overrides
  }))

describe('backup format', () => {
  it('round-trips MLLBK2 vault, db, metadata, and sanitized settings', () => {
    const db = Buffer.from([1, 2, 3, 4])
    const packed = packBackup(vault(), db, {
      createdAt: '2026-12-28T10:00:00.000Z',
      entryCount: 7,
      settings: { ...DEFAULT_SETTINGS, theme: 'dark', font: 'sahel', fontSize: 19 }
    })
    const r = unpackBackup(packed)
    expect(r.format).toBe(2)
    expect(r.db.equals(db)).toBe(true)
    expect(JSON.parse(r.vault.toString()).version).toBe(1)
    expect(r.meta.createdAt).toBe('2026-12-28T10:00:00.000Z')
    expect(r.meta.entryCount).toBe(7)
    expect(r.meta.hasSettings).toBe(true)
    expect(r.settings?.theme).toBe('dark')
    expect(r.settings?.font).toBe('sahel')
    expect(inspectBackup(packed)).toEqual(r.meta)
  })

  it('keeps reading legacy MLLBK1 backups', () => {
    const db = Buffer.from([5, 6, 7, 8])
    const r = unpackBackup(packBackupV1(vault(), db))
    expect(r.format).toBe(1)
    expect(r.db.equals(db)).toBe(true)
    expect(r.settings).toBeNull()
    expect(r.meta.createdAt).toBeNull()
    expect(r.meta.entryCount).toBeNull()
  })

  it('rejects tampered bytes in MLLBK2 via SHA-256 checksum', () => {
    const packed = Buffer.from(packBackup(vault(), Buffer.from([1, 2, 3, 4])))
    packed[packed.length - 1] ^= 0xff
    expect(() => unpackBackup(packed)).toThrow('BAD_BACKUP')
  })

  it('rejects files that are not backups', () => {
    expect(() => unpackBackup(Buffer.from('hello world, not a backup'))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(Buffer.alloc(0))).toThrow('BAD_BACKUP')
  })

  it('rejects truncated files, trailing garbage, and non-JSON vaults', () => {
    const ok = packBackup(vault(), Buffer.from([9, 10]))
    expect(() => unpackBackup(ok.subarray(0, 20))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(Buffer.concat([ok, Buffer.from([0])]))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(Buffer.from('nope'), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackupV1(Buffer.from('nope'), Buffer.from([9])))).toThrow('BAD_BACKUP')
  })

  it('rejects invalid KDF costs (too big, zero, negative, non-integer)', () => {
    expect(() => unpackBackup(packBackup(vault({ memoryKiB: 8_000_000 }), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(vault({ memoryKiB: 0 }), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(vault({ memoryKiB: -1 }), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(vault({ iterations: 999 }), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(vault({ iterations: 1.5 }), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(vault({ parallelism: 0 }), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(vault({ salt: 'not-hex!' }), Buffer.from([9])))).toThrow('BAD_BACKUP')
  })

  it('rejects malformed wrapped keys in vault.json', () => {
    expect(() => unpackBackup(packBackup(vault({}, { byPassword: {} }), Buffer.from([9])))).toThrow('BAD_BACKUP')
    expect(() => unpackBackup(packBackup(vault({}, { byRecovery: { iv: 'zz', ct: '00', tag: '00' } }), Buffer.from([9])))).toThrow('BAD_BACKUP')
  })
})
