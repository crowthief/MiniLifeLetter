import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_SETTINGS, Settings, Status } from '../../shared/types'
import { AuthScreen } from './AuthScreen'
import { IconBtn, IconChart, IconFocus, IconGear, IconLock, IconTrash } from './Icons'
import { Journal } from './Journal'

function BrowserPreviewNotice() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <section style={{
        maxWidth: 460,
        width: '100%',
        background: 'var(--panel)',
        border: '1px solid var(--border)',
        borderRadius: 16,
        padding: 28,
        textAlign: 'center'
      }}>
        <h1 style={{ margin: '0 0 8px', fontSize: '1.5rem' }}>MiniLifeLetter</h1>
        <p className="sub" style={{ margin: '0 0 20px', lineHeight: 1.8 }}>
          پیش‌نمایش مرورگر فعال است. برای اجرای کامل دیتابیس رمزنگاری‌شده و امکانات دسکتاپ، برنامه را با دستور{' '}
          <code dir="ltr">npm run dev:electron</code> روی ویندوز اجرا کنید.
        </p>
        <nav className="tools" aria-label="پیش‌نمایش آیکن‌های نوار ابزار" style={{ justifyContent: 'center' }}>
          <IconBtn icon={<IconChart />} label="آمار" onClick={() => {}} />
          <IconBtn icon={<IconTrash />} label="سطل زباله" onClick={() => {}} />
          <IconBtn icon={<IconFocus />} label="حالت تمرکز" onClick={() => {}} />
          <IconBtn icon={<IconGear />} label="تنظیمات" onClick={() => {}} active />
          <IconBtn icon={<IconLock />} label="قفل" onClick={() => {}} />
        </nav>
      </section>
    </main>
  )
}

export function App() {
  const hasApi = typeof window !== 'undefined' && Boolean(window.api)
  const [status, setStatus] = useState<Status | null>(null)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)

  useEffect(() => {
    const r = document.documentElement
    r.dataset.theme = settings.theme
    r.dataset.font = settings.font
    r.style.fontSize = `${settings.fontSize}px`
  }, [settings])

  // Every account has its own settings, so they are reloaded whenever the login state changes.
  const refresh = useCallback(async () => {
    if (!window.api) return
    const s = await window.api.status()
    setSettings(await window.api.getSettings())
    setStatus(s)
  }, [])

  useEffect(() => {
    if (!hasApi) return
    void refresh()
    return window.api.onLocked(() => void refresh())
  }, [hasApi, refresh])

  if (!hasApi) return <BrowserPreviewNotice />
  if (!status) return null
  if (!status.unlocked) return <AuthScreen status={status} onDone={() => void refresh()} />
  return (
    <Journal account={status.accounts.find((a) => a.id === status.activeId) ?? null}
      onLock={() => void window.api.lock()} settings={settings}
      onSettings={(s) => { setSettings(s); void window.api.setSettings(s).then(setSettings) }} />
  )
}
