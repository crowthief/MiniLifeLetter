import { useState } from 'react'
import type { Result, Settings } from '../../shared/types'
import { MESSAGES } from './AuthScreen'
import { TimePicker } from './TimePicker'

type Props = {
  settings: Settings
  onChange: (s: Settings) => void
  onClose: () => void
  onPdf: () => Promise<Result<boolean>>
  onMarkdown: () => Promise<Result<boolean>>
  entryCount: number
}

export function SettingsPanel({ settings: s, onChange, onClose, onPdf, onMarkdown, entryCount }: Props) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const [useAccountPw, setUseAccountPw] = useState(false)
  const [bkPw, setBkPw] = useState('')
  const [bkConfirm, setBkConfirm] = useState('')

  function resetBackupForm() {
    setBackupOpen(false)
    setUseAccountPw(false)
    setBkPw('')
    setBkConfirm('')
  }

  async function saveBackup(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    if (bkPw.length < 8) return setMsg(MESSAGES.PASSWORD_TOO_SHORT)
    if (!useAccountPw && bkPw !== bkConfirm) return setMsg('رمز پشتیبان و تکرار آن یکسان نیستند.')
    setBusy(true)
    try {
      const r = await window.api.backup({ password: bkPw, useAccountPassword: useAccountPw })
      if (!r.ok) {
        setMsg(MESSAGES[r.error])
      } else if (r.value) {
        setMsg('فایل پشتیبان رمزنگاری‌شده ذخیره شد.')
        resetBackupForm()
      } else {
        setMsg('')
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
          <button className="link" disabled={busy} onClick={() => { setMsg(''); setBackupOpen(!backupOpen) }}>
            پشتیبان‌گیری رمزنگاری‌شده
          </button>
          <button className="link" disabled={busy} onClick={() => void exportPdf()}>خروجی PDF همه‌ی خاطرات</button>
          <button className="link" disabled={busy} onClick={() => void exportMarkdown()}>خروجی Markdown</button>
        </div>
        {backupOpen && (
          <form className="restore-preview" onSubmit={saveBackup} aria-label="ساخت فایل پشتیبان رمزنگاری‌شده">
            <strong>رمزگذاری فایل پشتیبان</strong>
            <small className="sub">کل محتوای بکاپ (خاطرات، عکس‌ها، تاریخ، تعداد و تنظیمات) با این رمز قفل می‌شود. بازیابی فقط از صفحه ورود امکان‌پذیر است.</small>
            <label className="check-row" style={{ justifyContent: 'flex-start', margin: '2px 0' }}>
              <input type="checkbox" checked={useAccountPw} onChange={(e) => { setUseAccountPw(e.target.checked); setBkConfirm('') }} />
              استفاده از رمز فعلی حساب
            </label>
            <input type="password" placeholder={useAccountPw ? 'رمز فعلی حساب' : 'رمز فایل پشتیبان (حداقل ۸ کاراکتر)'}
              value={bkPw} onChange={(e) => setBkPw(e.target.value)} autoFocus />
            {!useAccountPw && (
              <input type="password" placeholder="تکرار رمز فایل پشتیبان"
                value={bkConfirm} onChange={(e) => setBkConfirm(e.target.value)} />
            )}
            <div className="row">
              <button type="submit" disabled={busy || !bkPw || (!useAccountPw && !bkConfirm)}>
                {busy ? 'در حال رمزنگاری…' : 'ذخیره فایل پشتیبان'}
              </button>
              <button type="button" className="link" disabled={busy} onClick={resetBackupForm}>انصراف</button>
            </div>
          </form>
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
