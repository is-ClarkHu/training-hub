// App-wide language state (SPEC §3: default follows the browser; user toggles
// zh/en anytime and the toggle re-renders DATA, not just labels). UI-chrome i18n
// (en.json/zh.json via i18next) is wired in a later module; this provides the
// shared lang signal that data rendering and resolve() consume now.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { TranslationTarget } from '../translation'
import i18n from './i18n'

const KEY = 'th.lang'

function detect(): TranslationTarget {
  const saved = typeof localStorage !== 'undefined' && localStorage.getItem(KEY)
  if (saved === 'en' || saved === 'zh') return saved
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')) {
    return 'zh'
  }
  return 'en'
}

interface LanguageContextValue {
  lang: TranslationTarget
  setLang: (l: TranslationTarget) => void
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<TranslationTarget>(detect)
  // Remembered per device: the switch lives in Settings now, too far away to flip on
  // every visit.
  const setLang = (l: TranslationTarget) => {
    localStorage.setItem(KEY, l)
    setLangState(l)
  }

  // Keep i18next (UI chrome) in lockstep with the data language.
  useEffect(() => {
    void i18n.changeLanguage(lang)
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  }, [lang])
  return (
    <LanguageContext.Provider value={{ lang, setLang }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage must be used within <LanguageProvider>')
  return ctx
}
