import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/types'
import {
  decryptBackup,
  inspectBackup,
  isEncryptedBackup,
  packBackup,
  packBackupV1,
  packEncryptedBackup,
  unpackBackup
} from './backup'

const wrapped = { iv: '00112233445566778899aabb', ct: 'deadbeef', tag: '00112233445566778899aabbccddeeff' }
const FAST_KDF = { iterations: 1, memoryKiB: 1024, parallelism: 1 }

const vault = (kdf: object = {}, overrides: object = {}): Buffer =>
  Buffer.from(JSON.stringify({
    version: 1,
    kdf: { salt: '0123456789abcdef', iterations: 3, memoryKiB: 65536, parallelism: 1, ...kdf },
    byPassword: wrapped,
    byRecovery: wrapped,
    ...overrides
  }))

describe('backup format', () => {
  it('encrypts MLLBK3 end-to-end and hides metadata while locked', async () => {
    const db = Buffer.from([1, 2, 3, 4, 5])
    const packed = await packEncryptedBackup(vault(), db, 'backup-secret-1', {
      createdAt: '2026-12-28T10:00:00.000Z',
      entryCount: 42,
      settings: { ...DEFAULT_SETTINGS, theme: 'dark', font: 'sahel' },
      kdfOverrides: FAST_KDF
    })
    expect(isEncryptedBackup(packed)).toBe(true)

    // Metadata must NOT be visible in plaintext before unlocking.
    expect(packed.toString('utf8')).not.toContain('sahel')
    expect(packed.toString('utf8')).not.toContain('2026-12-28T10:00:00.000Z')
    const meta = inspectBackup(packed)
    expect(meta).toEqual({
      format: 3,
      locked: true,
      createdAt: null,
      entryCount: null,
      hasSettings: false,
      byteLength: packed.length
    })

    // Wrong password and tampered ciphertext both fail with WRONG_BACKUP_PASSWORD.
    await expect(decryptBackup(packed, 'wrong-password-1')).rejects.toThrow('WRONG_BACKUP_PASSWORD')
    const tampered = Buffer.from(packed)
    tampered[tampered.length - 1] ^= 0xff
    await expect(decryptBackup(tampered, 'backup-secret-1')).rejects.toThrow('WRONG_BACKUP_PASSWORD')

    // Correct password unlocks full payload and metadata.
    const r = await decryptBackup(packed, 'backup-secret-1')
    expect(r.format).toBe(3)
    expect(r.db.equals(db)).toBe(true)
    expect(r.meta.locked).toBe(false)
    expect(r.meta.entryCount).toBe(42)
    expect(r.meta.createdAt).toBe('2026-12-28T10:00:00.000Z')
    expect(r.settings?.theme).toBe('dark')
    expect(r.settings?.font).toBe('sahel')
  })

  it('rejects short backup passwords when creating MLLBK3', async () => {
    await expect(packEncryptedBackup(vault(), Buffer.from([1]), 'short', { kdfOverrides: FAST_KDF }))
      .rejects.toThrow('PASSWORD_TOO_SHORT')
  })

  it('rejects absurd KDF costs in MLLBK3 before running argon2', () => {
    const header = Buffer.from(JSON.stringify({
      format: 3,
      kdf: { salt: '0123456789abcdef', iterations: 99, memoryKiB: 8_000_000, parallelism: 1 }
    }))
    const len = Buffer.alloc(4)
    len.writeUInt32BE(header.length)
    const crafted = Buffer.concat([Buffer.from('MLLBK3\n'), len, header, Buffer.alloc(64)])
    expect(() => inspectBackup(crafted)).toThrow('BAD_BACKUP')
  })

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
