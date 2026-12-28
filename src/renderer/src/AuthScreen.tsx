import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { ACCOUNT_COLORS, AccountInfo, AuthError, BackupPreview, Status } from '../../shared/types'
import logo from './assets/logo.png'
import { IconChevron, IconEye, IconEyeOff, IconPlus, IconWarn } from './Icons'

const fa = new Intl.NumberFormat('fa-IR')

export function formatBackupSize(bytes: number): string {
  if (bytes < 1024) return `${fa.format(bytes)} بایت`
  if (bytes < 1024 * 1024) return `${fa.format(Math.round(bytes / 102.4) / 10)} کیلوبایت`
  return `${fa.format(Math.round(bytes / (1024 * 102.4)) / 10)} مگابایت`
}

export function formatBackupDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
  } catch {
    return iso
  }
}

export const MESSAGES: Record<AuthError, string> = {
  PASSWORD_TOO_SHORT: 'رمز باید حداقل ۸ کاراکتر باشد.',
  WRONG_PASSWORD: 'رمز اشتباه است.',
  WRONG_RECOVERY_PHRASE: 'کلید بازیابی درست نیست.',
  INVALID_RECOVERY_PHRASE: 'کلید بازیابی باید ۲۴ کلمه‌ی معتبر باشد.',
  VAULT_EXISTS: 'قبلاً رمز ساخته شده است.',
  LOCKED: 'برنامه قفل است.',
  BAD_IMAGE: 'تصویر معتبر نیست (فقط PNG، JPEG، GIF و WebP تا ۱۰ مگابایت).',
  BAD_BACKUP: 'فایل پشتیبان معتبر نیست.',
  WRONG_BACKUP_PASSWORD: 'رمز فایل پشتیبان اشتباه است یا فایل آسیب دیده است.',
  BAD_NAME: 'نام حساب خالی است، بیش از ۳۰ حرف است یا تکراری است.',
  NO_ACCOUNT: 'این حساب پیدا نشد.',
  FUTURE_DATE: 'برای زمان آینده نمی‌شود خاطره ثبت کرد.',
  PERIOD_EXISTS: 'برای این ماه یا سال هم‌اکنون یک مرور فعال وجود دارد.',
  IO_ERROR: 'خطا در خواندن یا نوشتن فایل. دسترسی یا فضای دیسک را بررسی کنید.',
  UNKNOWN: 'خطای ناشناخته.'
}

type Step = 'pick' | 'login' | 'new' | 'adopt' | 'restore'

export function Avatar({ a, size = 44 }: { a: AccountInfo; size?: number }) {
  return (
    <span className="avatar" style={{ background: a.color, width: size, height: size, fontSize: size * 0.45 }}>
      {[...a.name][0]}
    </span>
  )
}

/** Frame shared by every login step: the brand above a centered card, on a soft background. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-stack">
        <div className="auth-brand">
          <img src={logo} alt="" width={40} height={40} />
          <span>MiniLifeLetter</span>
        </div>
        <main className="auth-card">{children}</main>
        <p className="auth-foot">همه‌ی خاطرات رمزنگاری می‌شوند و فقط روی همین دستگاه می‌مانند.</p>
      </div>
    </div>
  )
}

function ErrorBox({ text }: { text: string }) {
  // keyed by the text so the shake plays again on every new error
  return text ? <div key={text} className="auth-error" role="alert"><IconWarn />{text}</div> : null
}

function PasswordField(p: {
  label: string; name: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; autoComplete?: string
}) {
  const id = useId()
  const [show, setShow] = useState(false)
  return (
    <div className="af">
      <label htmlFor={id}>{p.label}</label>
      <div className="pw">
        <input id={id} name={p.name} type={show ? 'text' : 'password'} value={p.value} autoFocus={p.autoFocus}
          autoComplete={p.autoComplete} onChange={(e) => p.onChange(e.target.value)} />
        <button type="button" className="eye" aria-label={show ? 'پنهان کردن رمز' : 'نمایش رمز'} aria-pressed={show}
          onClick={() => setShow(!show)}>
          {show ? <IconEyeOff /> : <IconEye />}
        </button>
      </div>
    </div>
  )
}

function Phrase({ phrase, onDone }: { phrase: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false)
  return (
    <Frame>
      <h1>کلید بازیابی شما</h1>
      <div className="callout" role="note">
        <IconWarn />
        <p>این ۲۴ کلمه تنها راه بازیابی در صورت فراموشی رمز است. آن را روی کاغذ بنویسید و جای امنی نگه دارید. دوباره نمایش داده نمی‌شود.</p>
      </div>
      <ol className="phrase-grid" dir="ltr" aria-label="کلید بازیابی">
        {phrase.split(' ').map((w, i) => <li key={i}><span>{fa.format(i + 1)}</span>{w}</li>)}
      </ol>
      <label className="check-row">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        آن را ذخیره کردم
      </label>
      <button className="primary" disabled={!saved} onClick={onDone}>ورود به دفتر</button>
    </Frame>
  )
}

function NewAccountForm(p: {
  adopt: boolean; onCancel?: () => void; onRestore?: () => void; onCreated: (phrase: string | null) => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(ACCOUNT_COLORS[0])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nameId = useId()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!p.adopt && password !== confirm) return setError('رمز و تکرار آن یکسان نیستند.')
    setBusy(true)
    const r = p.adopt
      ? await window.api.adoptLegacy(name, color)
      : await window.api.createAccount(name, color, password)
    setBusy(false)
    if (!r.ok) return setError(MESSAGES[r.error])
    p.onCreated('recoveryPhrase' in r.value ? r.value.recoveryPhrase : null)
  }

  return (
    <Frame>
      <Avatar a={{ id: '', name: name.trim() || '؟', color }} size={72} />
      <h1>{p.adopt ? 'نام حساب شما' : 'حساب جدید'}</h1>
      <p className="sub">
        {p.adopt
          ? 'خاطرات و رمز فعلی شما بدون تغییر به این حساب می‌روند.'
          : 'هر حساب رمز و خاطرات جداگانه‌ی خودش را دارد.'}
      </p>
      <form className="auth-form" onSubmit={submit}>
        <div className="af">
          <label htmlFor={nameId}>نام حساب</label>
          <input id={nameId} name="account-name" autoFocus autoComplete="off" maxLength={30} value={name}
            onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="af">
          <span className="af-label" id="color-label">رنگ حساب</span>
          <div className="colors" role="radiogroup" aria-labelledby="color-label">
            {ACCOUNT_COLORS.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={`رنگ ${c}`}
                className={`swatch${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        {!p.adopt && <>
          <PasswordField label="رمز اصلی" name="password" value={password} onChange={setPassword} autoComplete="new-password" />
          <PasswordField label="تکرار رمز" name="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </>}
        <ErrorBox text={error} />
        <button className="primary" type="submit" disabled={busy || !name.trim()}>
          {busy ? 'کمی صبر کنید…' : p.adopt ? 'ادامه' : 'ساخت حساب'}
        </button>
      </form>
      {(p.onCancel || p.onRestore) && (
        <div className="auth-links">
          {p.onRestore && <button className="link" onClick={p.onRestore}>بازیابی از فایل پشتیبان</button>}
          {p.onCancel && <button className="link" onClick={p.onCancel}>بازگشت</button>}
        </div>
      )}
    </Frame>
  )
}

function RestoreAccountForm(p: {
  preview: BackupPreview
  onCancel: () => void
  onRestored: (a: AccountInfo) => void
}) {
  const [info, setInfo] = useState<BackupPreview>(p.preview)
  const [backupPassword, setBackupPassword] = useState('')
  const [name, setName] = useState('')
  const [color, setColor] = useState(ACCOUNT_COLORS[0])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const nameId = useId()

  async function unlock(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    const r = await window.api.unlockBackup(info.token, backupPassword)
    setBusy(false)
    if (!r.ok) return setError(MESSAGES[r.error])
    setBackupPassword('')
    setInfo(r.value)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    const r = await window.api.confirmRestoreAsAccount(info.token, name, color)
    setBusy(false)
    if (!r.ok) return setError(MESSAGES[r.error])
    p.onRestored(r.value)
  }

  if (info.locked) {
    return (
      <Frame>
        <h1>رمز فایل پشتیبان</h1>
        <p className="sub">این فایل پشتیبان رمزنگاری شده است ({formatBackupSize(info.byteLength)}). رمزی که هنگام پشتیبان‌گیری تعیین کرده‌اید را وارد کنید.</p>
        <form className="auth-form" onSubmit={unlock}>
          <PasswordField label="رمز فایل پشتیبان" name="backup-password" value={backupPassword}
            onChange={setBackupPassword} autoFocus autoComplete="off" />
          <ErrorBox text={error} />
          <button className="primary" type="submit" disabled={busy || !backupPassword}>
            {busy ? 'در حال رمزگشایی…' : 'باز کردن فایل پشتیبان'}
          </button>
        </form>
        <div className="auth-links">
          <button className="link" onClick={p.onCancel}>انصراف</button>
        </div>
      </Frame>
    )
  }

  return (
    <Frame>
      <Avatar a={{ id: '', name: name.trim() || '؟', color }} size={72} />
      <h1>بازیابی از پشتیبان</h1>
      <p className="sub">
        این فایل به‌عنوان یک حساب جداگانه اضافه می‌شود. پس از ایجاد، برای ورود به حساب از{' '}
        <strong>رمز اصلی حساب زمان پشتیبان‌گیری</strong> استفاده کنید.
      </p>
      <div className="restore-preview" role="region" aria-label="مشخصات فایل پشتیبان">
        <ul>
          <li>
            <span>نسخه فرمت</span>
            <span>{info.format === 3 ? 'رمزنگاری‌شده (نسخه ۳)' : info.format === 2 ? 'نسخه ۲ (با کنترل سلامت)' : 'قدیمی (نسخه ۱)'}</span>
          </li>
          {info.createdAt && <li><span>تاریخ ساخت</span><span>{formatBackupDate(info.createdAt)}</span></li>}
          {info.entryCount !== null && <li><span>تعداد خاطرات</span><span>{fa.format(info.entryCount)}</span></li>}
          <li><span>حجم فایل</span><span>{formatBackupSize(info.byteLength)}</span></li>
          <li><span>تنظیمات</span><span>{info.hasSettings ? 'همراه بکاپ' : 'ندارد'}</span></li>
        </ul>
      </div>
      <form className="auth-form" onSubmit={submit} style={{ marginTop: 14 }}>
        <div className="af">
          <label htmlFor={nameId}>نام حساب</label>
          <input id={nameId} name="account-name" autoFocus autoComplete="off" maxLength={30} value={name}
            onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="af">
          <span className="af-label" id="restore-color-label">رنگ حساب</span>
          <div className="colors" role="radiogroup" aria-labelledby="restore-color-label">
            {ACCOUNT_COLORS.map((c) => (
              <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={`رنگ ${c}`}
                className={`swatch${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        <ErrorBox text={error} />
        <button className="primary" type="submit" disabled={busy || !name.trim()}>
          {busy ? 'کمی صبر کنید…' : 'ایجاد حساب و بازیابی'}
        </button>
      </form>
      <div className="auth-links">
        <button className="link" onClick={p.onCancel}>انصراف</button>
      </div>
    </Frame>
  )
}

function LoginForm({ account, onBack, onDone }: { account: AccountInfo; onBack: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'recover'>('login')
  const [password, setPassword] = useState('')
  const [phrase, setPhrase] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const phraseId = useId()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const r = mode === 'login' ? await window.api.unlock(password) : await window.api.unlockWithRecovery(phrase, password)
    setBusy(false)
    if (r.ok) onDone()
    else setError(MESSAGES[r.error])
  }

  return (
    <Frame>
      <Avatar a={account} size={72} />
      <h1>{account.name}</h1>
      <p className="sub">{mode === 'login' ? 'برای ورود رمز را وارد کنید.' : 'کلید بازیابی و یک رمز جدید وارد کنید.'}</p>
      <form className="auth-form" onSubmit={submit}>
        {mode === 'recover' && (
          <div className="af">
            <label htmlFor={phraseId}>کلید بازیابی (۲۴ کلمه)</label>
            <textarea id={phraseId} name="phrase" dir="ltr" rows={3} value={phrase} onChange={(e) => setPhrase(e.target.value)} />
          </div>
        )}
        <PasswordField label={mode === 'recover' ? 'رمز جدید' : 'رمز اصلی'} name="password" value={password}
          onChange={setPassword} autoFocus autoComplete={mode === 'recover' ? 'new-password' : 'current-password'} />
        <ErrorBox text={error} />
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'کمی صبر کنید…' : mode === 'login' ? 'ورود' : 'بازیابی و ورود'}
        </button>
      </form>
      <div className="auth-links">
        <button className="link" onClick={() => { setMode(mode === 'login' ? 'recover' : 'login'); setError('') }}>
          {mode === 'login' ? 'رمز را فراموش کرده‌ام' : 'بازگشت به ورود'}
        </button>
        <button className="link" onClick={onBack}>تغییر حساب</button>
      </div>
    </Frame>
  )
}

export function AuthScreen({ status, onDone }: { status: Status; onDone: () => void }) {
  const [step, setStep] = useState<Step>(
    status.legacy ? 'adopt' : status.accounts.length === 0 ? 'new' : 'pick')
  const [account, setAccount] = useState<AccountInfo | null>(null)
  const [phrase, setPhrase] = useState<string | null>(null)
  const [restorePreview, setRestorePreview] = useState<BackupPreview | null>(null)
  const [pickError, setPickError] = useState('')
  const [picking, setPicking] = useState(false)

  async function startRestore() {
    setPickError('')
    setPicking(true)
    const r = await window.api.pickRestore()
    setPicking(false)
    if (!r.ok) return setPickError(MESSAGES[r.error])
    if (r.value) {
      setRestorePreview(r.value)
      setStep('restore')
    }
  }

  if (phrase) return <Phrase phrase={phrase} onDone={onDone} />

  if (step === 'restore' && restorePreview) {
    return (
      <RestoreAccountForm
        preview={restorePreview}
        onCancel={() => {
          setRestorePreview(null)
          setStep(status.accounts.length > 0 ? 'pick' : 'new')
        }}
        onRestored={(a) => {
          setRestorePreview(null)
          setAccount(a)
          setStep('login')
          onDone()
        }}
      />
    )
  }

  if (step === 'adopt' || step === 'new') {
    return (
      <NewAccountForm adopt={step === 'adopt'}
        onCancel={status.accounts.length > 0 ? () => setStep('pick') : undefined}
        onRestore={step === 'new' && status.accounts.length === 0 ? () => void startRestore() : undefined}
        onCreated={(ph) => { if (ph) setPhrase(ph); else { setStep('pick'); onDone() } }} />
    )
  }

  async function choose(a: AccountInfo) {
    const r = await window.api.selectAccount(a.id)
    if (r.ok) { setAccount(a); setStep('login') }
  }

  if (step === 'login' && account) return <LoginForm account={account} onBack={() => setStep('pick')} onDone={onDone} />

  return (
    <Frame>
      <h1>خوش آمدید</h1>
      <p className="sub">حساب خود را انتخاب کنید.</p>
      <ul className="accounts">
        {status.accounts.map((a) => (
          <li key={a.id}>
            <button className="account" onClick={() => void choose(a)}>
              <Avatar a={a} />
              <span className="acc-name">{a.name}</span>
              <span className="chev" aria-hidden="true"><IconChevron /></span>
            </button>
          </li>
        ))}
        <li>
          <button className="account add" onClick={() => setStep('new')}>
            <span className="plus" aria-hidden="true"><IconPlus /></span>
            <span className="acc-name">حساب جدید</span>
          </button>
        </li>
      </ul>
      {pickError && <div style={{ marginTop: 12 }}><ErrorBox text={pickError} /></div>}
      <div className="auth-links" style={{ justifyContent: 'center' }}>
        <button className="link" disabled={picking} onClick={() => void startRestore()}>
          {picking ? 'در حال بررسی…' : 'بازیابی از فایل پشتیبان'}
        </button>
      </div>
    </Frame>
  )
}
