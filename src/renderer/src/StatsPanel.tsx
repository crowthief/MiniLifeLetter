import { useEffect } from 'react'
import type { Entry } from '../../shared/types'
import { IconBtn, IconX } from './Icons'
import { streak, wordCount } from './stats'

export function StatsPanel({ entries, today, onClose }: { entries: Entry[]; today: string; onClose: () => void }) {
  const fa = new Intl.NumberFormat('fa-IR')
  const daily = entries.filter((e) => (e.scope ?? 'day') === 'day')
  const monthlyCount = entries.filter((e) => e.scope === 'month').length
  const yearlyCount = entries.filter((e) => e.scope === 'year').length
  const words = daily.reduce((n, e) => n + wordCount(e), 0)
  const days = streak(daily, today)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box modal-dialog" role="dialog" aria-modal="true" aria-labelledby="stats-title" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2 id="stats-title">آمار نوشتن</h2>
          <IconBtn icon={<IconX />} label="بستن" onClick={onClose} />
        </header>
        <div className="stats-grid">
          <div className="stat-cell">
            <strong>{fa.format(daily.length)}</strong>
            <span>خاطره روزانه</span>
          </div>
          <div className="stat-cell">
            <strong>{fa.format(words)}</strong>
            <span>کلمه</span>
          </div>
          <div className="stat-cell">
            <strong>{fa.format(days)}</strong>
            <span>روز پیاپی</span>
          </div>
        </div>
        {(monthlyCount > 0 || yearlyCount > 0) && (
          <p className="stats-extra">
            {[
              monthlyCount > 0 ? `${fa.format(monthlyCount)} مرور ماهانه` : '',
              yearlyCount > 0 ? `${fa.format(yearlyCount)} مرور سالانه` : ''
            ].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
    </div>
  )
}
