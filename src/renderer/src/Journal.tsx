import { Suspense, lazy, useDeferredValue, useEffect, useMemo, useState } from 'react'
import type { AccountInfo, Entry, EntryScope, Settings } from '../../shared/types'
import { localToday } from '../../shared/dates'
import {
  isFuturePeriod, matchesPeriod, periodCalendarLabel, periodKeyOfDate, periodLabel, periodStartIso, periodYearKey
} from '../../shared/periods'
import { SettingsPanel } from './SettingsPanel'
import { StatsPanel } from './StatsPanel'
import { buildMarkdownExport, buildPdfHtml } from './pdfHtml'
import { onThisDay } from './stats'
import { Calendar } from './Calendar'
import { CalKind } from './calendarMath'
import { Avatar } from './AuthScreen'
import { IconBtn, IconChart, IconExitFocus, IconFocus, IconGear, IconLock, IconPlus, IconTrash } from './Icons'
import { Trash } from './Trash'

// The editor (Tiptap/ProseMirror) is most of the app's code and the login screen does not need it.
const Editor = lazy(() => import('./Editor').then((m) => ({ default: m.Editor })))

const today = localToday

const fmt = (iso: string, kind: CalKind): string =>
  new Intl.DateTimeFormat(`fa-IR-u-ca-${kind === 'jalali' ? 'persian' : 'gregory'}`, { dateStyle: 'full' })
    .format(new Date(iso + 'T12:00:00'))

const plainText = (e: Entry): string =>
  (e.format === 'rich' ? e.body.replace(/<[^>]*>/g, ' ') : e.body).replace(/\s+/g, ' ').trim()

const plain = (e: Entry): string => {
  const scope = e.scope ?? 'day'
  const extra = scope === 'day' ? '' : ` ${periodLabel(scope, e.periodKey)} ${periodCalendarLabel(e.periodKey)}`
  return `${e.title}${extra} ${plainText(e)} ${e.tags.join(' ')}`.toLowerCase()
}

type JournalProps = {
  account: AccountInfo | null
  onLock: () => void
  settings: Settings
  onSettings: (s: Settings) => void
}

export function Journal({ account, onLock, settings, onSettings }: JournalProps) {
  const [panel, setPanel] = useState<'settings' | 'stats' | null>(null)
  const [focus, setFocus] = useState(false)
  const [entries, setEntries] = useState<Entry[]>([])
  const [tab, setTab] = useState<EntryScope>('day')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [kind, setKind] = useState<CalKind>('jalali')
  const [trashOpen, setTrashOpen] = useState(false)

  const reload = () => window.api.listEntries().then((r) => r.ok && setEntries(r.value))
  useEffect(() => { void reload() }, [])

  const dailyEntries = useMemo(() => entries.filter((e) => (e.scope ?? 'day') === 'day'), [entries])
  const monthlyEntries = useMemo(() => entries.filter((e) => e.scope === 'month'), [entries])
  const yearlyEntries = useMemo(() => entries.filter((e) => e.scope === 'year'), [entries])

  const allTags = useMemo(() => [...new Set(entries.flatMap((e) => e.tags))].sort(), [entries])
  const memories = useMemo(() => onThisDay(dailyEntries, today()), [dailyEntries])
  const marked = useMemo(() => new Set(dailyEntries.map((e) => e.entryDate)), [dailyEntries])
  const markedPeriods = useMemo(
    () => new Set(entries.filter((e) => e.scope !== 'day' && e.periodKey).map((e) => e.periodKey!)),
    [entries]
  )

  const tabEntries = tab === 'day' ? dailyEntries : tab === 'month' ? monthlyEntries : yearlyEntries

  // Searchable text is built once per change of the list, not once per keystroke in the search box.
  const haystack = useMemo(() => new Map(entries.map((e) => [e.id, plain(e)])), [entries])
  const deferredQuery = useDeferredValue(query)
  const shown = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return tabEntries.filter((e) =>
      (!q || haystack.get(e.id)!.includes(q)) &&
      (!tag || e.tags.includes(tag)) &&
      (tab !== 'day' || !day || e.entryDate === day))
  }, [tabEntries, haystack, deferredQuery, tag, tab, day])

  const dayEntries = useMemo(
    () => (day ? dailyEntries.filter((e) => e.entryDate === day) : []),
    [dailyEntries, day]
  )

  const active = entries.find((e) => e.id === activeId)

  const relatedDaily = useMemo(() => {
    if (!active || active.scope === 'day' || !active.periodKey) return []
    return dailyEntries
      .filter((d) => matchesPeriod(d.entryDate, active.scope as 'month' | 'year', active.periodKey))
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt - a.createdAt)
  }, [active, dailyEntries])

  const relatedMonthly = useMemo(() => {
    if (!active || active.scope !== 'year' || !active.periodKey) return []
    return monthlyEntries
      .filter((m) => periodYearKey(m.periodKey) === active.periodKey)
      .sort((a, b) => (a.periodKey ?? '').localeCompare(b.periodKey ?? ''))
  }, [active, monthlyEntries])

  function selectDay(iso: string | null) {
    setTab('day')
    setDay(iso)
    setActiveId(null)
  }

  function openEntry(id: string) {
    const target = entries.find((e) => e.id === id)
    if (!target) return
    setTab(target.scope ?? 'day')
    setDay(null)
    setActiveId(target.id)
  }

  async function create(date?: string) {
    const r = await window.api.saveEntry({
      title: '', body: '', format: 'rich', entryDate: date ?? day ?? today(), scope: 'day', periodKey: null, tags: []
    })
    if (!r.ok) return
    setTab('day')
    setEntries((es) => [r.value, ...es])
    setActiveId(r.value.id)
  }

  async function openPeriod(scope: 'month' | 'year', key: string) {
    setDay(null)
    setTab(scope)
    const existing = entries.find((e) => e.scope === scope && e.periodKey === key)
    if (existing) {
      setActiveId(existing.id)
      return
    }
    if (isFuturePeriod(scope, key, today())) return
    const startIso = periodStartIso(scope, key)
    if (!startIso) return
    const r = await window.api.saveEntry({
      title: '', body: '', format: 'rich', entryDate: startIso, scope, periodKey: key, tags: []
    })
    if (!r.ok) return
    setEntries((es) => (es.some((x) => x.id === r.value.id) ? es : [r.value, ...es]))
    setActiveId(r.value.id)
  }

  function handlePrimaryNew() {
    if (tab === 'day') void create()
    else void openPeriod(tab, periodKeyOfDate(today(), tab, kind))
  }

  async function trash(id: string) {
    if (!window.confirm('این خاطره به سطل زباله منتقل شود؟')) return
    const r = await window.api.trashEntry(id)
    if (!r.ok) return
    setEntries((es) => es.filter((e) => e.id !== id))
    setActiveId(null)
  }

  const onSaved = (e: Entry): void => setEntries((es) => es.map((x) => (x.id === e.id ? e : x)))
  const activePeriodKey = active && active.scope !== 'day' ? active.periodKey : null
  const primaryLabel = tab === 'day' ? 'خاطره‌ی جدید' : tab === 'month' ? 'مرور این ماه' : 'مرور امسال'
  const emptyListText = tab === 'day' ? 'خاطره‌ای پیدا نشد.' : tab === 'month' ? 'مرور ماهانه‌ای ثبت نشده.' : 'مرور سالانه‌ای ثبت نشده.'

  return (
    <div className={`layout${focus ? ' focus' : ''}`}>
      <aside>
        <header className="side-head">
          {account && <span className="who"><Avatar a={account} size={30} /><strong>{account.name}</strong></span>}
          <button className="new-btn" onClick={handlePrimaryNew}><IconPlus /> {primaryLabel}</button>
          <nav className="tools" aria-label="ابزارها">
            <IconBtn icon={<IconChart />} label="آمار" onClick={() => setPanel('stats')} />
            <IconBtn icon={<IconTrash />} label="سطل زباله" onClick={() => setTrashOpen(true)} />
            <IconBtn icon={focus ? <IconExitFocus /> : <IconFocus />} label={focus ? 'خروج از حالت تمرکز' : 'حالت تمرکز'}
              active={focus} onClick={() => setFocus(!focus)} />
            <IconBtn icon={<IconGear />} label="تنظیمات" onClick={() => setPanel('settings')} />
            <IconBtn icon={<IconLock />} label="قفل" onClick={onLock} />
          </nav>
        </header>
        {memories.length > 0 && (
          <div className="memories">
            <strong>در چنین روزی</strong>
            {memories.map((m) => (
              <button key={m.id} className="link" onClick={() => openEntry(m.id)}>
                {m.entryDate.slice(0, 4)} — {m.title || 'بدون عنوان'}
              </button>
            ))}
          </div>
        )}
        <Calendar
          kind={kind}
          onKind={setKind}
          marked={marked}
          markedPeriods={markedPeriods}
          selected={day}
          activePeriodKey={activePeriodKey}
          onSelect={selectDay}
          onOpenPeriod={(s, k) => void openPeriod(s, k)}
        />
        <div className="scope-tabs" role="tablist" aria-label="بخش خاطرات">
          {([
            ['day', 'روزانه'],
            ['month', 'ماهانه'],
            ['year', 'سالانه']
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? 'on' : ''}
              onClick={() => { setTab(key); if (key !== 'day') setDay(null) }}>
              {label}
            </button>
          ))}
        </div>
        <input className="search" placeholder="جستجو…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {allTags.length > 0 && (
          <div className="tag-filter">
            {allTags.map((t) => (
              <button key={t} className={`chip${tag === t ? ' on' : ''}`} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>
            ))}
          </div>
        )}
        <ul>
          {shown.map((e) => {
            const scope = e.scope ?? 'day'
            const isPeriod = scope !== 'day'
            return (
              <li key={e.id} className={e.id === activeId ? 'active' : ''} onClick={() => { setDay(null); setActiveId(e.id) }}>
                <strong>{e.title || (isPeriod ? periodLabel(scope, e.periodKey) : 'بدون عنوان')}</strong>
                <small className="side-period-meta">
                  <span>{isPeriod ? periodLabel(scope, e.periodKey) : fmt(e.entryDate, kind)}</span>
                  {isPeriod && <span className="side-cal-badge">{periodCalendarLabel(e.periodKey)}</span>}
                </small>
              </li>
            )
          })}
          {shown.length === 0 && <li className="none">{emptyListText}</li>}
        </ul>
      </aside>
      <main>
        {focus && (
          <button className="focus-exit icon-btn" onClick={() => setFocus(false)} title="خروج از حالت تمرکز" aria-label="خروج از حالت تمرکز">
            <IconExitFocus />
          </button>
        )}
        {active ? (
          <Suspense fallback={<p className="empty">…</p>}>
            <Editor
              key={active.id}
              entry={active}
              kind={kind}
              relatedMonthly={relatedMonthly}
              relatedDaily={relatedDaily}
              onOpenEntry={openEntry}
              onSaved={onSaved}
              onTrash={(id) => void trash(id)}
            />
          </Suspense>
        ) : day && tab === 'day' ? (
          <section className="day-view">
            <header className="day-view-head">
              <h2>{fmt(day, kind)}</h2>
              {dayEntries.length > 0 && (
                <button className="day-new-btn" onClick={() => void create(day)}>
                  <IconPlus /> ثبت خاطره برای این روز
                </button>
              )}
            </header>
            {dayEntries.length > 0 ? (
              <ul className="day-list">
                {dayEntries.map((e) => {
                  const preview = plainText(e)
                  return (
                    <li key={e.id}>
                      <button className="day-card" onClick={() => setActiveId(e.id)}>
                        <strong>{e.title || 'بدون عنوان'}</strong>
                        {preview && <p>{preview.length > 160 ? `${preview.slice(0, 160)}…` : preview}</p>}
                        {e.tags.length > 0 && (
                          <span className="day-card-tags">
                            {e.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="day-empty">
                <p>خاطره‌ای برای این روز ثبت نشده است.</p>
                <button onClick={() => void create(day)}>
                  <IconPlus /> ثبت خاطره برای این روز
                </button>
              </div>
            )}
          </section>
        ) : (
          <p className="empty">
            {tab === 'day'
              ? 'یک خاطره انتخاب کنید یا خاطره‌ی جدید بسازید.'
              : tab === 'month'
                ? 'مرور یک ماه را انتخاب کنید یا روی نام ماه در تقویم کلیک کنید.'
                : 'مرور یک سال را انتخاب کنید یا دکمه‌ی «مرور سال» زیر تقویم را بزنید.'}
          </p>
        )}
      </main>
      {panel === 'settings' && <SettingsPanel settings={settings} onChange={onSettings} onClose={() => setPanel(null)}
        onPdf={async () => {
          if (entries.length === 0) return { ok: true, value: false }
          return window.api.exportPdf(buildPdfHtml(entries, (d) => fmt(d, kind)))
        }}
        onMarkdown={async () => {
          if (entries.length === 0) return { ok: true, value: false }
          return window.api.exportMarkdown(buildMarkdownExport(entries, (d) => fmt(d, kind)))
        }}
        entryCount={entries.length} />}
      {panel === 'stats' && <StatsPanel entries={entries} today={today()} onClose={() => setPanel(null)} />}
      {trashOpen && <Trash onClose={() => { setTrashOpen(false); void reload() }} />}
    </div>
  )
}
