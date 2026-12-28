import { describe, expect, it } from 'vitest'
import {
  isFuturePeriod, isValidPeriodKey, matchesPeriod, monthKey, parsePeriodKey,
  periodKeyOfDate, periodLabel, periodParts, periodStartIso, periodYearKey, yearKey
} from './periods'

describe('periods', () => {
  it('computes Jalali and Gregorian keys independently', () => {
    expect(periodKeyOfDate('2026-12-28', 'month', 'jalali')).toBe('jalali:1405-10')
    expect(periodKeyOfDate('2026-12-28', 'year', 'jalali')).toBe('jalali:1405')
    expect(periodKeyOfDate('2026-12-28', 'month', 'gregorian')).toBe('gregorian:2026-12')
    expect(periodKeyOfDate('2026-12-28', 'year', 'gregorian')).toBe('gregorian:2026')
    expect(monthKey('jalali', 1405, 1)).toBe('jalali:1405-01')
    expect(yearKey('jalali', 1405)).toBe('jalali:1405')
  })

  it('validates and parses period keys', () => {
    expect(parsePeriodKey('jalali:1405-10')).toEqual({ kind: 'jalali', scope: 'month', y: 1405, m: 10 })
    expect(parsePeriodKey('gregorian:2026')).toEqual({ kind: 'gregorian', scope: 'year', y: 2026 })
    expect(isValidPeriodKey('month', 'jalali:1405-13')).toBe(false)
    expect(isValidPeriodKey('month', 'jalali:1405')).toBe(false)
    expect(isValidPeriodKey('year', 'jalali:1405-10')).toBe(false)
    expect(isValidPeriodKey('month', 'bad:1405-01')).toBe(false)
  })

  it('finds exact Gregorian start dates for Jalali and Gregorian periods', () => {
    const d1 = periodStartIso('month', 'jalali:1405-10')!
    expect(periodParts(d1, 'jalali')).toEqual({ y: 1405, m: 10, d: 1 })
    const y1 = periodStartIso('year', 'jalali:1405')!
    expect(periodParts(y1, 'jalali')).toEqual({ y: 1405, m: 1, d: 1 })
    expect(periodStartIso('month', 'gregorian:2026-12')).toBe('2026-12-01')
    expect(periodStartIso('year', 'gregorian:2026')).toBe('2026-01-01')
  })

  it('allows current and past periods while blocking future ones', () => {
    const today = '2026-12-28' // 1405-10-07 Jalali
    expect(isFuturePeriod('month', 'jalali:1405-10', today)).toBe(false)
    expect(isFuturePeriod('month', 'jalali:1405-09', today)).toBe(false)
    expect(isFuturePeriod('month', 'jalali:1405-11', today)).toBe(true)
    expect(isFuturePeriod('year', 'jalali:1405', today)).toBe(false)
    expect(isFuturePeriod('year', 'jalali:1406', today)).toBe(true)
    expect(isFuturePeriod('month', 'gregorian:2026-12', today)).toBe(false)
    expect(isFuturePeriod('month', 'gregorian:2027-01', today)).toBe(true)
  })

  it('matches daily entries to month/year periods in the right calendar and builds labels', () => {
    expect(matchesPeriod('2026-12-28', 'month', 'jalali:1405-10')).toBe(true)
    expect(matchesPeriod('2026-12-28', 'month', 'jalali:1405-09')).toBe(false)
    expect(matchesPeriod('2026-12-28', 'year', 'jalali:1405')).toBe(true)
    expect(matchesPeriod('2026-01-10', 'year', 'jalali:1405')).toBe(false)
    expect(periodYearKey('jalali:1405-10')).toBe('jalali:1405')
    expect(periodLabel('year', 'jalali:1405')).toContain('۱۴۰۵')
    expect(periodLabel('month', 'jalali:1405-10')).toContain('دی')
  })
})
