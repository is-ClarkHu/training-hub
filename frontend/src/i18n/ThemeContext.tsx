// Theme (light / dark / auto). Sets data-theme on <html>; auto follows the OS.
// Persisted in localStorage. Placed alongside i18n as another app-wide preference.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type ThemePref = 'light' | 'dark' | 'auto'
const KEY = 'th.theme'

function systemDark(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches
}
function resolve(pref: ThemePref): 'light' | 'dark' {
  if (pref === 'auto') return systemDark() ? 'dark' : 'light'
  return pref
}

interface ThemeCtx {
  pref: ThemePref
  /** What is actually on screen (auto resolved) — for canvases, which can't read CSS vars. */
  theme: 'light' | 'dark'
  setPref: (p: ThemePref) => void
}
const ThemeContext = createContext<ThemeCtx | undefined>(undefined)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(() => (localStorage.getItem(KEY) as ThemePref) || 'dark')
  const [theme, setTheme] = useState(() => resolve(pref))

  useEffect(() => {
    const apply = () => {
      document.documentElement.dataset.theme = resolve(pref)
      setTheme(resolve(pref))
    }
    apply()
    if (pref !== 'auto') return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [pref])

  function setPref(p: ThemePref) {
    localStorage.setItem(KEY, p)
    setPrefState(p)
  }

  return <ThemeContext.Provider value={{ pref, theme, setPref }}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>')
  return ctx
}
