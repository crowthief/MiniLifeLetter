import { memo, useMemo, useState } from 'react'
import { isFuture, localToday } from '../../shared/dates'
import { isFuturePeriod, monthKey, yearKey } from '../../shared/periods'
import { CalKind, monthOf, shiftMonth } from './calendarMath'

const WEEK = {
  jalali: ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'],
  gregorian: ['ی', 'د', 'س', 'چ', 'پ', 'ج', 'ش']
}

type Props = {
  kind: CalKind
  onKind: (k: CalKind) => void
  marked: Set<string> // ISO dates that have daily entries
  markedPeriods: Set<string> // period keys that have month/year reflections
  selected: string | null
  activePeriodKey: string | null
  onSelect: (iso: string | null) => void
  onOpenPeriod: (scope: 'month' | 'year', key: string) => void
}

const fa = new Intl.NumberFormat('fa-IR', { useGrouping: false })

export const Calendar = memo(function Calendar({
  kind, onKind, marked, markedPeriods, selected, activePeriodKey, onSelect, onOpenPeriod
}: Props) {
  const today = localToday()
  const [anchor, setAnchor] = useState(today)
  const month = useMemo(() => monthOf(anchor, kind), [anchor, kind])
  const curMonthKey = monthKey(kind, month.year, month.month)
  const curYearKey = yearKey(kind, month.year)
  const monthFuture = isFuturePeriod('month', curMonthKey, today)
  const yearFuture = isFuturePeriod('year', curYearKey, today)
  const hasMonth = markedPeriods.has(curMonthKey)
  const hasYear = markedPeriods.has(curYearKey)

  return (
    <div className="cal">
      <div className="cal-head">
        <button className="link" onClick={() => setAnchor(shiftMonth(anchor, kind, -1))} aria-label="ماه قبل">›</button>
        <button
          className={`cal-title-btn${hasMonth ? ' has' : ''}${activePeriodKey === curMonthKey ? ' on' : ''}`}
          disabled={monthFuture}
          title={monthFuture ? 'ماه آینده هنوز نرسیده است' : (hasMonth ? 'باز کردن مرور این ماه' : 'ثبت مرور برای این ماه')}
          onClick={() => onOpenPeriod('month', curMonthKey)}>
          <span>{month.title}</span>
          {hasMonth && <i className="period-dot" aria-hidden="true" />}
        </button>
        <button className="link" onClick={() => setAnchor(shiftMonth(anchor, kind, 1))} aria-label="ماه بعد">‹</button>
      </div>
      <div className="cal-grid">
        {WEEK[kind].map((w) => <span key={w} className="dow">{w}</span>)}
        {Array.from({ length: month.offset }, (_, i) => <span key={`o${i}`} />)}
        {month.cells.map((c) => (
          <button key={c.iso} disabled={isFuture(c.iso, today)}
            aria-current={c.iso === today ? 'date' : undefined}
            className={`day${marked.has(c.iso) ? ' has' : ''}${selected === c.iso ? ' sel' : ''}${c.iso === today ? ' today' : ''}`}
            onClick={() => onSelect(selected === c.iso ? null : c.iso)}>
            {fa.format(c.day)}
          </button>
        ))}
      </div>
      <div className="cal-foot">
        <button
          className={`link cal-year-btn${hasYear ? ' has' : ''}${activePeriodKey === curYearKey ? ' on' : ''}`}
          disabled={yearFuture}
          title={yearFuture ? 'سال آینده هنوز نرسیده است' : (hasYear ? 'باز کردن مرور این سال' : 'ثبت مرور برای این سال')}
          onClick={() => onOpenPeriod('year', curYearKey)}>
          <span>مرور سال {fa.format(month.year)}</span>
          {hasYear && <i className="period-dot" aria-hidden="true" />}
        </button>
        <button className="link" onClick={() => onKind(kind === 'jalali' ? 'gregorian' : 'jalali')}>
          {kind === 'jalali' ? 'نمایش میلادی' : 'نمایش شمسی'}
        </button>
      </div>
    </div>
  )
})
