import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Settings } from '../shared/types'
import { KdfParams, deriveKek, newKdfParams } from './crypto'
import { sanitize } from './settings'

const MAGIC_V1 = Buffer.from('MLLBK1\n')
const MAGIC_V2 = Buffer.from('MLLBK2\n')
const MAGIC_V3 = Buffer.from('MLLBK3\n')
const MAX_HEADER_BYTES = 1024 * 1024 // 1 MiB ceiling for backup metadata JSON
const IV_BYTES = 12
const TAG_BYTES = 16
const MIN_BACKUP_PASSWORD_LENGTH = 8

interface BackupHeaderV2 {
  format: 2
  createdAt: string
  entryCount?: number
  vaultLength: number
  dbLength: number
  sha256: string
  settings?: Settings
}

interface BackupHeaderV3 {
  format: 3
  kdf: KdfParams
}

export interface BackupMeta {
  format: 1 | 2 | 3
  locked: boolean
  createdAt: string | null
  entryCount: number | null
  hasSettings: boolean
  byteLength: number
}

export interface UnpackedBackup {
  format: 1 | 2 | 3
  vault: Buffer
  db: Buffer
  settings: Settings | null
  meta: BackupMeta
}

export interface PackBackupOptions {
  createdAt?: string
  entryCount?: number
  settings?: Settings
  kdfOverrides?: Partial<{ iterations: number; memoryKiB: number; parallelism: number }>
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

function validateKdf(k: unknown): KdfParams {
  if (!isRecord(k)) bad()
  const ok =
    isEvenHex(k.salt) &&
    isIntIn(k.memoryKiB, 1, 1_048_576) &&
    isIntIn(k.iterations, 1, 20) &&
    isIntIn(k.parallelism, 1, 8)
  if (!ok) bad()
  return {
    salt: k.salt as string,
    iterations: k.iterations as number,
    memoryKiB: k.memoryKiB as number,
    parallelism: k.parallelism as number
  }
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
  validateKdf(v.kdf)
}

// Legacy MLLBK1 layout: MAGIC_V1 | uint32 vault length | vault.json | journal.db
export function packBackupV1(vault: Buffer, db: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(vault.length)
  return Buffer.concat([MAGIC_V1, len, vault, db])
}

// MLLBK2 layout: MAGIC_V2 | uint32 header length | header.json | vault.json | journal.db
// Used directly for legacy compatibility and as the plaintext payload wrapped inside MLLBK3.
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

// MLLBK3 layout: MAGIC_V3 | uint32 header length | { format: 3, kdf } | iv(12) | tag(16) | ciphertext(MLLBK2)
// Encrypts everything (including metadata, entryCount, and settings) with Argon2id + AES-256-GCM.
export async function packEncryptedBackup(
  vault: Buffer,
  db: Buffer,
  password: string,
  opts: PackBackupOptions = {}
): Promise<Buffer> {
  if (password.length < MIN_BACKUP_PASSWORD_LENGTH) throw new Error('PASSWORD_TOO_SHORT')
  const kdf = newKdfParams(opts.kdfOverrides)
  const kek = await deriveKek(password, kdf)
  try {
    const inner = packBackup(vault, db, opts)
    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv('aes-256-gcm', kek, iv)
    const ct = Buffer.concat([cipher.update(inner), cipher.final()])
    const tag = cipher.getAuthTag()
    const header: BackupHeaderV3 = { format: 3, kdf }
    const headerBuf = Buffer.from(JSON.stringify(header), 'utf8')
    const len = Buffer.alloc(4)
    len.writeUInt32BE(headerBuf.length)
    return Buffer.concat([MAGIC_V3, len, headerBuf, iv, tag, ct])
  } finally {
    kek.fill(0)
  }
}

export function isEncryptedBackup(buf: Buffer): boolean {
  return buf.length >= MAGIC_V3.length && buf.subarray(0, MAGIC_V3.length).equals(MAGIC_V3)
}

function parseV3Envelope(buf: Buffer): { kdf: KdfParams; iv: Buffer; tag: Buffer; ct: Buffer } {
  const start = MAGIC_V3.length + 4
  if (buf.length < start) bad()
  const headerLen = buf.readUInt32BE(MAGIC_V3.length)
  if (headerLen === 0 || headerLen > MAX_HEADER_BYTES || start + headerLen + IV_BYTES + TAG_BYTES >= buf.length) bad()
  let h: unknown
  try {
    h = JSON.parse(buf.subarray(start, start + headerLen).toString('utf8'))
  } catch {
    bad()
  }
  if (!isRecord(h) || h.format !== 3) bad()
  const kdf = validateKdf(h.kdf)
  const ivStart = start + headerLen
  const tagStart = ivStart + IV_BYTES
  const ctStart = tagStart + TAG_BYTES
  return {
    kdf,
    iv: buf.subarray(ivStart, tagStart),
    tag: buf.subarray(tagStart, ctStart),
    ct: buf.subarray(ctStart)
  }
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
      locked: false,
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
      locked: false,
      createdAt: h.createdAt,
      entryCount: typeof h.entryCount === 'number' ? h.entryCount : null,
      hasSettings: settings !== null,
      byteLength: buf.length
    }
  }
}

/** Parses and strictly validates unencrypted backup formats (MLLBK2 and legacy MLLBK1). */
export function unpackBackup(buf: Buffer): UnpackedBackup {
  if (buf.length < 11) bad()
  if (buf.subarray(0, MAGIC_V2.length).equals(MAGIC_V2)) return unpackV2(buf)
  if (buf.subarray(0, MAGIC_V1.length).equals(MAGIC_V1)) return unpackV1(buf)
  bad()
}

/** Decrypts and validates a password-protected MLLBK3 backup file. */
export async function decryptBackup(buf: Buffer, password: string): Promise<UnpackedBackup> {
  if (!isEncryptedBackup(buf)) bad()
  const { kdf, iv, tag, ct } = parseV3Envelope(buf)
  const kek = await deriveKek(password, kdf)
  let inner: Buffer
  try {
    const decipher = createDecipheriv('aes-256-gcm', kek, iv)
    decipher.setAuthTag(tag)
    inner = Buffer.concat([decipher.update(ct), decipher.final()])
  } catch {
    throw new Error('WRONG_BACKUP_PASSWORD')
  } finally {
    kek.fill(0)
  }
  const unpacked = unpackV2(inner)
  return {
    ...unpacked,
    format: 3,
    meta: {
      ...unpacked.meta,
      format: 3,
      locked: false,
      byteLength: buf.length
    }
  }
}

/** Inspects a backup file safely without requiring a password. MLLBK3 exposes no metadata while locked. */
export function inspectBackup(buf: Buffer): BackupMeta {
  if (isEncryptedBackup(buf)) {
    parseV3Envelope(buf)
    return {
      format: 3,
      locked: true,
      createdAt: null,
      entryCount: null,
      hasSettings: false,
      byteLength: buf.length
    }
  }
  return unpackBackup(buf).meta
}
