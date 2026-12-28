import { useEffect } from 'react'
import type { Entry } from '../../shared/types'
import { IconBtn, IconX } from './Icons'
import { streak, wordCount } from './stats'

export function StatsPanel({ entries, today, onClose }: { entries: Entry[]; today: string; onClose: () => void }) {
  const fa = new Intl.NumberFormat('fa-IR')
  const words = entries.reduce((n, e) => n + wordCount(e), 0)
  const days = streak(entries, today)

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
            <strong>{fa.format(entries.length)}</strong>
            <span>خاطره</span>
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
      </div>
    </div>
  )
}
