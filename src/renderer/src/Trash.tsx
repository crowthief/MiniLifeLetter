import { useEffect, useState } from 'react'
import type { Entry } from '../../shared/types'
import { IconBtn, IconRestore, IconTrash, IconX } from './Icons'

const fmtDeleted = (ts: number | null): string => {
  if (!ts) return ''
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { dateStyle: 'medium' }).format(new Date(ts))
  } catch {
    return ''
  }
}

export function Trash({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<Entry[]>([])

  useEffect(() => {
    void window.api.listTrash().then((r) => r.ok && setItems(r.value))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function act(id: string, kind: 'restore' | 'delete') {
    if (kind === 'delete' && !window.confirm('این خاطره برای همیشه پاک شود؟ قابل بازگشت نیست.')) return
    const r = kind === 'restore' ? await window.api.restoreEntry(id) : await window.api.deleteForever(id)
    if (r.ok) setItems((xs) => xs.filter((x) => x.id !== id))
  }

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box modal-dialog" role="dialog" aria-modal="true" aria-labelledby="trash-title" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div>
            <h2 id="trash-title">سطل زباله</h2>
            <small className="sub">خاطرات حذف‌شده بعد از ۳۰ روز خودکار پاک می‌شوند.</small>
          </div>
          <IconBtn icon={<IconX />} label="بستن" onClick={onClose} />
        </header>
        <ul className="trash-list">
          {items.map((e) => (
            <li key={e.id}>
              <div className="trash-item-meta">
                <strong>{e.title || 'بدون عنوان'}</strong>
                {e.deletedAt && <small>{fmtDeleted(e.deletedAt)}</small>}
              </div>
              <div className="trash-actions">
                <button className="btn-secondary btn-sm" onClick={() => void act(e.id, 'restore')}>
                  <IconRestore /> بازیابی
                </button>
                <button className="btn-danger-outline btn-sm" onClick={() => void act(e.id, 'delete')}>
                  <IconTrash /> حذف نهایی
                </button>
              </div>
            </li>
          ))}
          {items.length === 0 && <li className="none trash-empty">سطل زباله خالی است.</li>}
        </ul>
      </div>
    </div>
  )
}
