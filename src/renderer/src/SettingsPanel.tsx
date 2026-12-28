import { useEffect, useState } from 'react'
import type { Result, Settings } from '../../shared/types'
import { MESSAGES } from './AuthScreen'
import {
  IconBell,
  IconBtn,
  IconCheck,
  IconDownload,
  IconPalette,
  IconShield,
  IconUser,
  IconWarn,
  IconX
} from './Icons'
import { TimePicker } from './TimePicker'

type Props = {
  settings: Settings
  onChange: (s: Settings) => void
  onClose: () => void
  onPdf: () => Promise<Result<boolean>>
  onMarkdown: () => Promise<Result<boolean>>
  entryCount: number
}

type Tab = 'appearance' | 'security' | 'export' | 'account'
type Notice = { kind: 'ok' | 'error'; text: string } | null

const fa = new Intl.NumberFormat('fa-IR')

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'appearance', label: 'ظاهر', icon: <IconPalette /> },
  { id: 'security', label: 'امنیت و یادآور', icon: <IconBell /> },
  { id: 'export', label: 'پشتیبان و خروجی', icon: <IconDownload /> },
  { id: 'account', label: 'حساب', icon: <IconUser /> }
]

const THEMES: { value: Settings['theme']; label: string }[] = [
  { value: 'system', label: 'مطابق سیستم' },
  { value: 'light', label: 'روشن' },
  { value: 'dark', label: 'تیره' }
]

const FONTS: { value: Settings['font']; label: string }[] = [
  { value: 'vazirmatn', label: 'وزیرمتن' },
  { value: 'sahel', label: 'ساحل' },
  { value: 'system', label: 'سیستم' }
]

export function SettingsPanel({ settings: s, onChange, onClose, onPdf, onMarkdown, entryCount }: Props) {
  const [tab, setTab] = useState<Tab>('appearance')
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)

  const [backupOpen, setBackupOpen] = useState(false)
  const [useAccountPw, setUseAccountPw] = useState(false)
  const [bkPw, setBkPw] = useState('')
  const [bkConfirm, setBkConfirm] = useState('')

  const [pw, setPw] = useState({ old: '', next: '' })
  const [delPw, setDelPw] = useState('')
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...s, [k]: v })

  function switchTab(next: Tab) {
    setTab(next)
    setNotice(null)
  }

  function resetBackupForm() {
    setBackupOpen(false)
    setUseAccountPw(false)
    setBkPw('')
    setBkConfirm('')
  }

  async function saveBackup(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    if (bkPw.length < 8) return setNotice({ kind: 'error', text: MESSAGES.PASSWORD_TOO_SHORT })
    if (!useAccountPw && bkPw !== bkConfirm) return setNotice({ kind: 'error', text: 'رمز پشتیبان و تکرار آن یکسان نیستند.' })
    setBusy(true)
    try {
      const r = await window.api.backup({ password: bkPw, useAccountPassword: useAccountPw })
      if (!r.ok) {
        setNotice({ kind: 'error', text: MESSAGES[r.error] })
      } else if (r.value) {
        setNotice({ kind: 'ok', text: 'فایل پشتیبان رمزنگاری‌شده ذخیره شد.' })
        resetBackupForm()
      }
    } finally {
      setBusy(false)
    }
  }

  async function exportPdf() {
    if (entryCount === 0) return setNotice({ kind: 'error', text: 'خاطره‌ای برای خروجی PDF وجود ندارد.' })
    setBusy(true)
    setNotice(null)
    try {
      const r = await onPdf()
      if (!r.ok) setNotice({ kind: 'error', text: MESSAGES[r.error] })
      else if (r.value) setNotice({ kind: 'ok', text: 'فایل PDF ذخیره شد.' })
    } finally {
      setBusy(false)
    }
  }

  async function exportMarkdown() {
    if (entryCount === 0) return setNotice({ kind: 'error', text: 'خاطره‌ای برای خروجی Markdown وجود ندارد.' })
    setBusy(true)
    setNotice(null)
    try {
      const r = await onMarkdown()
      if (!r.ok) setNotice({ kind: 'error', text: MESSAGES[r.error] })
      else if (r.value) setNotice({ kind: 'ok', text: 'فایل Markdown ذخیره شد.' })
    } finally {
      setBusy(false)
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    setBusy(true)
    try {
      const r = await window.api.changePassword(pw.old, pw.next)
      if (r.ok) {
        setNotice({ kind: 'ok', text: 'رمز حساب با موفقیت تغییر کرد.' })
        setPw({ old: '', next: '' })
      } else {
        setNotice({ kind: 'error', text: MESSAGES[r.error] })
      }
    } finally {
      setBusy(false)
    }
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    setBusy(true)
    try {
      const r = await window.api.deleteAccount(delPw)
      if (!r.ok) setNotice({ kind: 'error', text: MESSAGES[r.error] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal" onClick={onClose}>
      <div
        className="modal-box settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head settings-head">
          <h2 id="settings-title">تنظیمات</h2>
          <IconBtn icon={<IconX />} label="بستن" onClick={onClose} />
        </header>

        <div className="settings-body">
          <nav className="settings-nav" role="tablist" aria-label="بخش‌های تنظیمات">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`settings-tab${tab === t.id ? ' on' : ''}`}
                onClick={() => switchTab(t.id)}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          <div className="settings-pane" role="tabpanel">
            {tab === 'appearance' && (
              <div className="settings-section">
                <div className="setting-block">
                  <div className="setting-copy">
                    <strong>تم</strong>
                    <small>ظاهر روشن، تیره یا هماهنگ با تنظیمات ویندوز.</small>
                  </div>
                  <div className="segmented" role="radiogroup" aria-label="تم">
                    {THEMES.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        role="radio"
                        aria-checked={s.theme === t.value}
                        className={s.theme === t.value ? 'on' : ''}
                        onClick={() => set('theme', t.value)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-block">
                  <div className="setting-copy">
                    <strong>فونت</strong>
                    <small>فونت نوشتن در دفتر خاطرات و خروجی PDF.</small>
                  </div>
                  <div className="segmented" role="radiogroup" aria-label="فونت">
                    {FONTS.map((f) => (
                      <button
                        key={f.value}
                        type="button"
                        role="radio"
                        aria-checked={s.font === f.value}
                        className={s.font === f.value ? 'on' : ''}
                        onClick={() => set('font', f.value)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-block">
                  <div className="setting-row-inline">
                    <div className="setting-copy">
                      <strong>اندازه‌ی متن</strong>
                      <small>اندازه پایه نوشته‌ها در برنامه.</small>
                    </div>
                    <span className="setting-value">{fa.format(s.fontSize)} پیکسل</span>
                  </div>
                  <input
                    className="range"
                    type="range"
                    min={14}
                    max={24}
                    value={s.fontSize}
                    aria-label="اندازه‌ی متن"
                    onChange={(e) => set('fontSize', Number(e.target.value))}
                  />
                  <p className="font-sample">نمونه متن فارسی: هر روز فرصتی تازه برای ثبت یک خاطره‌ی ماندگار است.</p>
                </div>
              </div>
            )}

            {tab === 'security' && (
              <div className="settings-section">
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>قفل خودکار</strong>
                    <small>پس از این مدت عدم فعالیت، برنامه خودکار قفل می‌شود.</small>
                  </div>
                  <div className="num-unit">
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={s.idleMinutes}
                      aria-label="مدت قفل خودکار به دقیقه"
                      onChange={(e) => set('idleMinutes', Number(e.target.value) || 5)}
                    />
                    <span>دقیقه</span>
                  </div>
                </div>

                <div className="setting-divider" />

                <TimePicker value={s.reminder} onChange={(v) => set('reminder', v)} />
              </div>
            )}

            {tab === 'export' && (
              <div className="settings-section">
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>پشتیبان‌گیری رمزنگاری‌شده</strong>
                    <small>کل خاطرات، عکس‌ها و تنظیمات در یک فایل <span dir="ltr">.mlbackup</span> قفل می‌شود. بازیابی فقط از صفحه ورود انجام می‌شود.</small>
                  </div>
                  <button
                    type="button"
                    className={backupOpen ? 'btn-secondary' : 'btn-primary'}
                    disabled={busy}
                    onClick={() => { setNotice(null); setBackupOpen(!backupOpen) }}
                  >
                    <IconShield />
                    <span>{backupOpen ? 'بستن فرم' : 'پشتیبان‌گیری'}</span>
                  </button>
                </div>

                {backupOpen && (
                  <form className="subpanel" onSubmit={saveBackup} aria-label="ساخت فایل پشتیبان رمزنگاری‌شده">
                    <label className="check-inline">
                      <input
                        type="checkbox"
                        checked={useAccountPw}
                        onChange={(e) => { setUseAccountPw(e.target.checked); setBkConfirm('') }}
                      />
                      <span>استفاده از رمز فعلی حساب</span>
                    </label>
                    <input
                      type="password"
                      placeholder={useAccountPw ? 'رمز فعلی حساب' : 'رمز فایل پشتیبان (حداقل ۸ کاراکتر)'}
                      value={bkPw}
                      onChange={(e) => setBkPw(e.target.value)}
                      autoFocus
                    />
                    {!useAccountPw && (
                      <input
                        type="password"
                        placeholder="تکرار رمز فایل پشتیبان"
                        value={bkConfirm}
                        onChange={(e) => setBkConfirm(e.target.value)}
                      />
                    )}
                    <div className="btn-group">
                      <button type="submit" disabled={busy || !bkPw || (!useAccountPw && !bkConfirm)}>
                        {busy ? 'در حال رمزنگاری…' : 'ذخیره فایل پشتیبان'}
                      </button>
                      <button type="button" className="btn-secondary" disabled={busy} onClick={resetBackupForm}>
                        انصراف
                      </button>
                    </div>
                  </form>
                )}

                <div className="setting-divider" />

                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>خروجی PDF</strong>
                    <small>
                      {entryCount > 0
                        ? `همه‌ی ${fa.format(entryCount)} خاطره با فونت انتخابی در یک فایل چاپی.`
                        : 'هنوز خاطره‌ای برای خروجی ثبت نشده است.'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy || entryCount === 0}
                    onClick={() => void exportPdf()}
                  >
                    <IconDownload />
                    <span>دانلود PDF</span>
                  </button>
                </div>

                <div className="setting-divider" />

                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>خروجی Markdown</strong>
                    <small>نسخه‌ی متنی قابل خواندن و انتقال همه‌ی خاطرات در یک فایل <span dir="ltr">.md</span>.</small>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy || entryCount === 0}
                    onClick={() => void exportMarkdown()}
                  >
                    <IconDownload />
                    <span>دانلود Markdown</span>
                  </button>
                </div>
              </div>
            )}

            {tab === 'account' && (
              <div className="settings-section">
                <form className="setting-block" onSubmit={changePassword}>
                  <div className="setting-copy">
                    <strong>تغییر رمز حساب</strong>
                    <small>رمز فعلی را وارد کنید تا رمز جدید روی کلید اصلی حساب اعمال شود.</small>
                  </div>
                  <input
                    type="password"
                    placeholder="رمز فعلی"
                    autoComplete="current-password"
                    value={pw.old}
                    onChange={(e) => setPw({ ...pw, old: e.target.value })}
                  />
                  <input
                    type="password"
                    placeholder="رمز جدید (حداقل ۸ کاراکتر)"
                    autoComplete="new-password"
                    value={pw.next}
                    onChange={(e) => setPw({ ...pw, next: e.target.value })}
                  />
                  <div className="btn-group">
                    <button type="submit" disabled={busy || !pw.old || !pw.next}>ثبت رمز جدید</button>
                  </div>
                </form>

                <div className="setting-divider" />

                <div className="setting-block danger-zone">
                  <div className="setting-copy">
                    <strong>حذف این حساب</strong>
                    <small>همه‌ی خاطرات و پیوست‌های این حساب برای همیشه حذف می‌شوند و قابل بازگشت نیستند.</small>
                  </div>
                  {!armed ? (
                    <div className="btn-group">
                      <button type="button" className="btn-danger-outline" onClick={() => setArmed(true)}>
                        حذف این حساب…
                      </button>
                    </div>
                  ) : (
                    <form className="subpanel danger" onSubmit={deleteAccount}>
                      <small className="error">قبل از حذف مطمئن شوید فایل پشتیبان دارید.</small>
                      <input
                        type="password"
                        placeholder="رمز این حساب برای تأیید"
                        value={delPw}
                        onChange={(e) => setDelPw(e.target.value)}
                        autoFocus
                      />
                      <div className="btn-group">
                        <button type="submit" className="btn-danger-solid" disabled={busy || !delPw}>
                          حذف برای همیشه
                        </button>
                        <button type="button" className="btn-secondary" onClick={() => { setArmed(false); setDelPw('') }}>
                          انصراف
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}

            {notice && (
              <div className={`settings-notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
                {notice.kind === 'ok' ? <IconCheck /> : <IconWarn />}
                <span>{notice.text}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
