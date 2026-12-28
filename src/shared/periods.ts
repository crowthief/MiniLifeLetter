import { localToday } from './dates'
import type { CalKind } from './types'

const PARTS_FMT: Record<CalKind, Intl.DateTimeFormat> = {
  jalali: new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' }),
  gregorian: new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' })
}

const MONTH_LABEL_FMT: Record<CalKind, Intl.DateTimeFormat> = {
  jalali: new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long' }),
  gregorian: new Intl.DateTimeFormat('fa-IR-u-ca-gregory', { year: 'numeric', month: 'long' })
}

const FA_INT = new Intl.NumberFormat('fa-IR', { useGrouping: false })

const pad2 = (n: number): string => String(n).padStart(2, '0')
const toIso = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
const noon = (iso: string): Date => new Date(iso + 'T12:00:00')

export interface CalendarParts {
  y: number
  m: number
  d: number
}

export function periodParts(isoDate: string, kind: CalKind): CalendarParts {
  const o: Record<string, number> = {}
  for (const p of PARTS_FMT[kind].formatToParts(noon(isoDate))) {
    if (p.type !== 'literal') o[p.type] = Number(p.value)
  }
  return { y: o.year, m: o.month, d: o.day }
}

export const monthKey = (kind: CalKind, y: number, m: number): string =>
  `${kind}:${y}-${pad2(m)}`

export const yearKey = (kind: CalKind, y: number): string =>
  `${kind}:${y}`

export interface ParsedPeriodKey {
  kind: CalKind
  scope: 'month' | 'year'
  y: number
  m?: number
}

const MONTH_RE = /^(jalali|gregorian):(\d{4})-(\d{2})$/
const YEAR_RE = /^(jalali|gregorian):(\d{4})$/

export function parsePeriodKey(key: string | null | undefined): ParsedPeriodKey | null {
  if (!key) return null
  const mm = MONTH_RE.exec(key)
  if (mm) {
    const y = Number(mm[2])
    const m = Number(mm[3])
    if (y >= 1 && y <= 9999 && m >= 1 && m <= 12) {
      return { kind: mm[1] as CalKind, scope: 'month', y, m }
    }
    return null
  }
  const ym = YEAR_RE.exec(key)
  if (ym) {
    const y = Number(ym[2])
    if (y >= 1 && y <= 9999) {
      return { kind: ym[1] as CalKind, scope: 'year', y }
    }
    return null
  }
  return null
}

export function isValidPeriodKey(scope: 'month' | 'year', key: string | null | undefined): key is string {
  const parsed = parsePeriodKey(key)
  return parsed !== null && parsed.scope === scope
}

export function periodKeyOfDate(isoDate: string, scope: 'month' | 'year', kind: CalKind): string {
  const p = periodParts(isoDate, kind)
  return scope === 'month' ? monthKey(kind, p.y, p.m) : yearKey(kind, p.y)
}

export function isFuturePeriod(scope: 'month' | 'year', key: string | null | undefined, today = localToday()): boolean {
  const parsed = parsePeriodKey(key)
  if (!parsed || parsed.scope !== scope) return true
  const cur = periodParts(today, parsed.kind)
  if (parsed.y !== cur.y) return parsed.y > cur.y
  if (scope === 'month') return (parsed.m ?? 1) > cur.m
  return false
}

const compareParts = (a: CalendarParts, targetY: number, targetM: number, targetD: number): number => {
  if (a.y !== targetY) return a.y - targetY
  if (a.m !== targetM) return a.m - targetM
  return a.d - targetD
}

/** Finds the exact Gregorian YYYY-MM-DD corresponding to day 1 of a Jalali or Gregorian month/year. */
export function periodStartIso(scope: 'month' | 'year', key: string): string | null {
  const parsed = parsePeriodKey(key)
  if (!parsed || parsed.scope !== scope) return null
  const targetM = scope === 'month' ? (parsed.m ?? 1) : 1
  if (parsed.kind === 'gregorian') {
    return `${String(parsed.y).padStart(4, '0')}-${pad2(targetM)}-01`
  }
  // Jalali year y begins around March 20-21 of Gregorian year y + 621.
  const est = new Date(parsed.y + 621, 2, 21, 12, 0, 0)
  if (targetM > 1) est.setDate(est.getDate() + Math.round((targetM - 1) * 30.4))
  const d = new Date(est)
  for (let i = 0; i < 420; i++) {
    const cur = periodParts(toIso(d), 'jalali')
    const diff = compareParts(cur, parsed.y, targetM, 1)
    if (diff === 0) return toIso(d)
    d.setDate(d.getDate() + (diff < 0 ? 1 : -1))
  }
  return null
}

/** Display label such as «دی ۱۴۰۵», «دسامبر ۲۰۲۶», «سال ۱۴۰۵» or «سال ۲۰۲۶». */
export function periodLabel(scope: 'month' | 'year', key: string | null | undefined): string {
  const parsed = parsePeriodKey(key)
  if (!parsed) return ''
  if (scope === 'year') return `سال ${FA_INT.format(parsed.y)}`
  const start = periodStartIso('month', key!)
  if (!start) return `${FA_INT.format(parsed.y)}/${FA_INT.format(parsed.m ?? 1)}`
  return MONTH_LABEL_FMT[parsed.kind].format(noon(start))
}

export function periodCalendarLabel(key: string | null | undefined): string {
  const parsed = parsePeriodKey(key)
  if (!parsed) return ''
  return parsed.kind === 'jalali' ? 'شمسی' : 'میلادی'
}

export function periodYearKey(monthPeriodKey: string | null | undefined): string | null {
  const parsed = parsePeriodKey(monthPeriodKey)
  if (!parsed) return null
  return yearKey(parsed.kind, parsed.y)
}

export function matchesPeriod(entryDate: string, scope: 'month' | 'year', key: string | null | undefined): boolean {
  const parsed = parsePeriodKey(key)
  if (!parsed || parsed.scope !== scope) return false
  const p = periodParts(entryDate, parsed.kind)
  if (p.y !== parsed.y) return false
  if (scope === 'month') return p.m === parsed.m
  return true
}
