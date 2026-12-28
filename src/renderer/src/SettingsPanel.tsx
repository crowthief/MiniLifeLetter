import { useState } from 'react'
import type { BackupPreview, Result, Settings } from '../../shared/types'
import { MESSAGES, formatBackupDate, formatBackupSize } from './AuthScreen'
import { TimePicker } from './TimePicker'

type Props = {
  settings: Settings
  onChange: (s: Settings) => void
  onClose: () => void
  onPdf: () => Promise<Result<boolean>>
  onMarkdown: () => Promise<Result<boolean>>
  entryCount: number
}

const fa = new Intl.NumberFormat('fa-IR')

export function SettingsPanel({ settings: s, onChange, onClose, onPdf, onMarkdown, entryCount }: Props) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<BackupPreview | null>(null)

  async function backup() {
    setBusy(true)
    setMsg('')
    try {
      const r = await window.api.backup()
      setMsg(r.ok ? (r.value ? 'پشتیبان ذخیره شد.' : '') : MESSAGES[r.error])
    } finally {
      setBusy(false)
    }
  }

  async function pickRestore() {
    setBusy(true)
    setMsg('')
    setPreview(null)
    try {
      const r = await window.api.pickRestore()
      if (!r.ok) setMsg(MESSAGES[r.error])
      else if (r.value) setPreview(r.value)
    } finally {
      setBusy(false)
    }
  }

  async function confirmRestore() {
    if (!preview) return
    setBusy(true)
    setMsg('')
    try {
      const r = await window.api.confirmRestore(preview.token)
      setPreview(null)
      if (!r.ok) setMsg(MESSAGES[r.error])
      else if (r.value) {
        setMsg('بازیابی انجام شد. در حال بازگشت به صفحه ورود…')
        setTimeout(() => window.location.reload(), 600)
      }
    } finally {
      setBusy(false)
    }
  }

  async function exportPdf() {
    if (entryCount === 0) {
      setMsg('خاطره‌ای برای خروجی PDF وجود ندارد.')
      return
    }
    setBusy(true)
    setMsg('')
    try {
      const r = await onPdf()
      setMsg(r.ok ? (r.value ? 'فایل PDF ذخیره شد.' : '') : MESSAGES[r.error])
    } finally {
      setBusy(false)
    }
  }

  async function exportMarkdown() {
    if (entryCount === 0) {
      setMsg('خاطره‌ای برای خروجی Markdown وجود ندارد.')
      return
    }
    setBusy(true)
    setMsg('')
    try {
      const r = await onMarkdown()
      setMsg(r.ok ? (r.value ? 'فایل Markdown ذخیره شد.' : '') : MESSAGES[r.error])
    } finally {
      setBusy(false)
    }
  }

  const [pw, setPw] = useState({ old: '', next: '' })
  const [delPw, setDelPw] = useState('')
  const [armed, setArmed] = useState(false)

  async function changePassword() {
    const r = await window.api.changePassword(pw.old, pw.next)
    setMsg(r.ok ? 'رمز عوض شد.' : MESSAGES[r.error])
    if (r.ok) setPw({ old: '', next: '' })
  }
  async function deleteAccount() {
    const r = await window.api.deleteAccount(delPw)
    if (!r.ok) setMsg(MESSAGES[r.error])
  }
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...s, [k]: v })
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box form" onClick={(e) => e.stopPropagation()}>
        <h2>تنظیمات</h2>
        <label>تم
          <select value={s.theme} onChange={(e) => set('theme', e.target.value as Settings['theme'])}>
            <option value="system">مطابق سیستم</option><option value="light">روشن</option><option value="dark">تیره</option>
          </select>
        </label>
        <label>فونت
          <select value={s.font} onChange={(e) => set('font', e.target.value as Settings['font'])}>
            <option value="vazirmatn">وزیرمتن</option><option value="sahel">ساحل</option><option value="system">فونت سیستم</option>
          </select>
        </label>
        <label>اندازه‌ی متن ({s.fontSize})
          <input type="range" min={14} max={24} value={s.fontSize} onChange={(e) => set('fontSize', Number(e.target.value))} />
        </label>
        <label>قفل خودکار بعد از (دقیقه)
          <input type="number" min={1} max={120} value={s.idleMinutes}
            onChange={(e) => set('idleMinutes', Number(e.target.value) || 5)} />
        </label>
        <div className="field">یادآور روزانه
          <TimePicker value={s.reminder} onChange={(v) => set('reminder', v)} />
        </div>
        <div className="row">
          <button className="link" disabled={busy} onClick={() => void backup()}>پشتیبان‌گیری</button>
          <button className="link" disabled={busy} onClick={() => void pickRestore()}>بازیابی از پشتیبان</button>
          <button className="link" disabled={busy} onClick={() => void exportPdf()}>خروجی PDF همه‌ی خاطرات</button>
          <button className="link" disabled={busy} onClick={() => void exportMarkdown()}>خروجی Markdown</button>
        </div>
        {preview && (
          <div className="restore-preview" role="region" aria-label="پیش‌نمایش فایل پشتیبان">
            <strong>مشخصات فایل پشتیبان</strong>
            <ul>
              <li><span>نسخه فرمت</span><span>{preview.format === 2 ? 'جدید (با کنترل سلامت)' : 'قدیمی (نسخه ۱)'}</span></li>
              {preview.createdAt && <li><span>تاریخ ساخت</span><span>{formatBackupDate(preview.createdAt)}</span></li>}
              {preview.entryCount !== null && <li><span>تعداد خاطرات</span><span>{fa.format(preview.entryCount)}</span></li>}
              <li><span>حجم فایل</span><span>{formatBackupSize(preview.byteLength)}</span></li>
              <li><span>تنظیمات</span><span>{preview.hasSettings ? 'همراه بکاپ' : 'ندارد'}</span></li>
            </ul>
            <small className="sub">اطلاعات فعلی این حساب کنار گذاشته می‌شود (پاک نمی‌شود) و برنامه برای ورود با رمز بکاپ قفل خواهد شد.</small>
            <div className="row">
              <button disabled={busy} onClick={() => void confirmRestore()}>تأیید و بازیابی</button>
              <button className="link" disabled={busy} onClick={() => setPreview(null)}>انصراف</button>
            </div>
          </div>
        )}
        <details className="acct">
          <summary>حساب</summary>
          <input type="password" placeholder="رمز فعلی" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} />
          <input type="password" placeholder="رمز جدید" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <button className="link" disabled={!pw.old || !pw.next} onClick={() => void changePassword()}>تغییر رمز</button>
          <hr />
          {!armed ? <button className="danger" onClick={() => setArmed(true)}>حذف این حساب…</button> : <>
            <small className="error">همه‌ی خاطرات این حساب برای همیشه پاک می‌شود. فایل پشتیبان ندارید؟ اول پشتیبان بگیرید.</small>
            <input type="password" placeholder="رمز این حساب" value={delPw} onChange={(e) => setDelPw(e.target.value)} />
            <button className="danger" disabled={!delPw} onClick={() => void deleteAccount()}>حذف برای همیشه</button>
          </>}
        </details>
        {msg && <small role="status">{msg}</small>}
        <small className="sub">یادآور فقط وقتی کار می‌کند که برنامه باز باشد. </small>
        <button onClick={onClose}>بستن</button>
      </div>
    </div>
  )
}
