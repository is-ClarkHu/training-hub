import { Suspense, lazy, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AuthProvider, AuthGate, useAuth } from './features/auth'
import { LanguageProvider, ThemeProvider, useLanguage } from './i18n'
import { UndoProvider } from './undo'
import { startSync } from './sync'
import './App.css'

const LogScreen = lazy(() => import('./features/log').then((m) => ({ default: m.LogScreen })))
const HistoryScreen = lazy(() => import('./features/history').then((m) => ({ default: m.HistoryScreen })))
const DashboardScreen = lazy(() => import('./features/dashboard').then((m) => ({ default: m.DashboardScreen })))
const InjuriesScreen = lazy(() => import('./features/injuries').then((m) => ({ default: m.InjuriesScreen })))
const CycleScreen = lazy(() => import('./features/cycle').then((m) => ({ default: m.CycleScreen })))
const AssistantScreen = lazy(() => import('./features/assistant').then((m) => ({ default: m.AssistantScreen })))
const SettingsScreen = lazy(() => import('./features/settings').then((m) => ({ default: m.SettingsScreen })))

// Desktop shows every tab in the sidebar. A phone gets the most used ones in a bottom
// bar, with the rest behind "More".
const BAR_TABS = ['Log', 'History', 'Dashboard', 'Assistant'] as const
const MORE_TABS = ['Cycle', 'Injuries', 'Settings'] as const
type Tab = (typeof BAR_TABS)[number] | (typeof MORE_TABS)[number]
const TABS: readonly Tab[] = ['Log', 'History', 'Dashboard', 'Injuries', 'Cycle', 'Assistant', 'Settings']

const ICONS: Record<(typeof BAR_TABS)[number] | 'more', string> = {
  Log: 'M12 5v14M5 12h14',
  History: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  Dashboard: 'M5 20v-7M12 20V4M19 20v-10',
  Assistant: 'M20 15a3 3 0 0 1-3 3H9l-5 3V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
}
function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}

function AppShell() {
  const { session } = useAuth()
  const { lang } = useLanguage()
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('Log')
  const [moreOpen, setMoreOpen] = useState(false)

  // Background sync once authenticated (§3): now, on focus/online, every 2 min.
  useEffect(() => startSync(), [])

  function pick(tb: Tab) {
    setTab(tb)
    setMoreOpen(false)
  }

  const inMore = (MORE_TABS as readonly Tab[]).includes(tab)

  return (
    <div className="app-shell">
      <header className="app-bar">
        <span className="app-logo">training&middot;hub</span>
        <span className="app-current">{t(`tabs.${tab}`)}</span>
      </header>

      <div className="app-body">
        <aside className="app-drawer">
          <div className="app-drawer-head">
            <span className="app-drawer-email">{session?.user.email}</span>
          </div>
          <nav aria-label="sections">
            {TABS.map((tb) => (
              <button
                key={tb}
                type="button"
                className={`app-drawer-item ${tb === tab ? 'is-active' : ''}`}
                aria-current={tb === tab ? 'page' : undefined}
                onClick={() => pick(tb)}
              >
                {t(`tabs.${tb}`)}
              </button>
            ))}
          </nav>
        </aside>

        <main className="app-main">
          <Suspense fallback={<div className="app-loading">{lang === 'zh' ? '加载中…' : 'Loading…'}</div>}>
            {tab === 'Log' && <LogScreen />}
            {tab === 'History' && <HistoryScreen />}
            {tab === 'Dashboard' && <DashboardScreen />}
            {tab === 'Injuries' && <InjuriesScreen />}
            {tab === 'Cycle' && <CycleScreen />}
            {tab === 'Assistant' && <AssistantScreen />}
            {tab === 'Settings' && <SettingsScreen />}
          </Suspense>
        </main>
      </div>

      {moreOpen && (
        <>
          <div className="app-more-backdrop" onClick={() => setMoreOpen(false)} />
          <div className="app-more" id="app-more">
            {MORE_TABS.map((tb) => (
              <button key={tb} type="button" className={`app-drawer-item ${tb === tab ? 'is-active' : ''}`} onClick={() => pick(tb)}>
                {t(`tabs.${tb}`)}
              </button>
            ))}
          </div>
        </>
      )}
      <nav className="app-nav" aria-label="main">
        {BAR_TABS.map((tb) => (
          <button key={tb} type="button" className={tb === tab ? 'is-active' : ''} aria-current={tb === tab ? 'page' : undefined} onClick={() => pick(tb)}>
            <Icon name={tb} />
            <span>{t(`tabs.${tb}`)}</span>
          </button>
        ))}
        <button type="button" className={inMore ? 'is-active' : ''} aria-expanded={moreOpen} aria-controls="app-more" onClick={() => setMoreOpen((o) => !o)}>
          <Icon name="more" />
          <span>{t('tabs.more')}</span>
        </button>
      </nav>
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <AuthGate>
            <UndoProvider>
              <AppShell />
            </UndoProvider>
          </AuthGate>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  )
}
