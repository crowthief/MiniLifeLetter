import { createHash, timingSafeEqual } from 'node:crypto'
import type { Settings } from '../shared/types'
import { sanitize } from './settings'

const MAGIC_V1 = Buffer.from('MLLBK1\n')
const MAGIC_V2 = Buffer.from('MLLBK2\n')
const MAX_HEADER_BYTES = 1024 * 1024 // 1 MiB ceiling for backup metadata JSON

interface BackupHeaderV2 {
  format: 2
  createdAt: string
  entryCount?: number
  vaultLength: number
  dbLength: number
  sha256: string
  settings?: Settings
}

export interface BackupMeta {
  format: 1 | 2
  createdAt: string | null
  entryCount: number | null
  hasSettings: boolean
  byteLength: number
}

export interface UnpackedBackup {
  format: 1 | 2
  vault: Buffer
  db: Buffer
  settings: Settings | null
  meta: BackupMeta
}

export interface PackBackupOptions {
  createdAt?: string
  entryCount?: number
  settings?: Settings
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isEvenHex = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length % 2 === 0 && /^[0-9a-f]+$/i.test(v)

const isIntIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

const isWrapped = (v: unknown): boolean =>
  isRecord(v) && isEvenHex(v.iv) && isEvenHex(v.ct) && isEvenHex(v.tag)

function digest(vault: Buffer, db: Buffer): string {
  return createHash('sha256').update(vault).update(db).digest('hex')
}

function bad(): never {
  throw new Error('BAD_BACKUP')
}

function validateVaultJson(vault: Buffer): void {
  let v: unknown
  try {
    v = JSON.parse(vault.toString('utf8'))
  } catch {
    bad()
  }
  if (!isRecord(v) || v.version !== 1) bad()
  if (!isWrapped(v.byPassword) || !isWrapped(v.byRecovery)) bad()
  const k = v.kdf
  if (!isRecord(k)) bad()
  const ok =
    isEvenHex(k.salt) &&
    isIntIn(k.memoryKiB, 1, 1_048_576) &&
    isIntIn(k.iterations, 1, 20) &&
    isIntIn(k.parallelism, 1, 8)
  if (!ok) bad()
}

// Legacy MLLBK1 layout: MAGIC_V1 | uint32 vault length | vault.json | journal.db
export function packBackupV1(vault: Buffer, db: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(vault.length)
  return Buffer.concat([MAGIC_V1, len, vault, db])
}

// MLLBK2 layout: MAGIC_V2 | uint32 header length | header.json | vault.json | journal.db
// Includes SHA-256 over (vault || db), timestamp, entry count, and optional sanitized settings.
export function packBackup(vault: Buffer, db: Buffer, opts: PackBackupOptions = {}): Buffer {
  const header: BackupHeaderV2 = {
    format: 2,
    createdAt: opts.createdAt ?? new Date().toISOString(),
    ...(typeof opts.entryCount === 'number' && Number.isInteger(opts.entryCount) && opts.entryCount >= 0
      ? { entryCount: opts.entryCount }
      : {}),
    vaultLength: vault.length,
    dbLength: db.length,
    sha256: digest(vault, db),
    ...(opts.settings ? { settings: sanitize(opts.settings) } : {})
  }
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(headerBuf.length)
  return Buffer.concat([MAGIC_V2, len, headerBuf, vault, db])
}

function unpackV1(buf: Buffer): UnpackedBackup {
  const start = MAGIC_V1.length + 4
  if (buf.length < start) bad()
  const vaultLen = buf.readUInt32BE(MAGIC_V1.length)
  const end = start + vaultLen
  if (vaultLen === 0 || end >= buf.length) bad()
  const vault = buf.subarray(start, end)
  const db = buf.subarray(end)
  validateVaultJson(vault)
  return {
    format: 1,
    vault,
    db,
    settings: null,
    meta: {
      format: 1,
      createdAt: null,
      entryCount: null,
      hasSettings: false,
      byteLength: buf.length
    }
  }
}

function unpackV2(buf: Buffer): UnpackedBackup {
  const start = MAGIC_V2.length + 4
  if (buf.length < start) bad()
  const headerLen = buf.readUInt32BE(MAGIC_V2.length)
  if (headerLen === 0 || headerLen > MAX_HEADER_BYTES || start + headerLen > buf.length) bad()
  let h: unknown
  try {
    h = JSON.parse(buf.subarray(start, start + headerLen).toString('utf8'))
  } catch {
    bad()
  }
  if (!isRecord(h) || h.format !== 2) bad()
  if (typeof h.createdAt !== 'string' || Number.isNaN(Date.parse(h.createdAt))) bad()
  if (!isIntIn(h.vaultLength, 1, buf.length) || !isIntIn(h.dbLength, 1, buf.length)) bad()
  if (!isEvenHex(h.sha256) || h.sha256.length !== 64) bad()
  if (h.entryCount !== undefined && !isIntIn(h.entryCount, 0, 10_000_000)) bad()

  const vaultStart = start + headerLen
  const dbStart = vaultStart + h.vaultLength
  const totalEnd = dbStart + h.dbLength
  if (totalEnd !== buf.length) bad()

  const vault = buf.subarray(vaultStart, dbStart)
  const db = buf.subarray(dbStart, totalEnd)

  const expected = Buffer.from(h.sha256, 'hex')
  const actual = Buffer.from(digest(vault, db), 'hex')
  if (!timingSafeEqual(expected, actual)) bad()

  validateVaultJson(vault)

  const settings = isRecord(h.settings) ? sanitize(h.settings) : null
  return {
    format: 2,
    vault,
    db,
    settings,
    meta: {
      format: 2,
      createdAt: h.createdAt,
      entryCount: typeof h.entryCount === 'number' ? h.entryCount : null,
      hasSettings: settings !== null,
      byteLength: buf.length
    }
  }
}

/** Parses and strictly validates an untrusted backup file (supports MLLBK2 and legacy MLLBK1). */
export function unpackBackup(buf: Buffer): UnpackedBackup {
  if (buf.length < 11) bad()
  if (buf.subarray(0, MAGIC_V2.length).equals(MAGIC_V2)) return unpackV2(buf)
  if (buf.subarray(0, MAGIC_V1.length).equals(MAGIC_V1)) return unpackV1(buf)
  bad()
}

/** Validates a backup buffer and returns metadata safe to preview in the UI. */
export function inspectBackup(buf: Buffer): BackupMeta {
  return unpackBackup(buf).meta
}
