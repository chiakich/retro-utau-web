import { WORDS } from './locales'

export type Lang = 'zh' | 'ja' | 'en'

const KEY = 'retro-utau.lang'
const LANGS: Lang[] = ['zh', 'ja', 'en']

function detect(): Lang {
  // Tests and workers have no page to translate.
  if (typeof document === 'undefined') return 'zh'
  try {
    const saved = localStorage.getItem(KEY) as Lang
    if (LANGS.includes(saved)) return saved
  } catch {
    // Storage is blocked; go by the browser.
  }
  return LANGS.find((l) => navigator.language.toLowerCase().startsWith(l)) ?? 'en'
}

export const lang = detect()
export const LOCALE = { zh: 'zh-Hant-TW', ja: 'ja', en: 'en' }[lang]
if (typeof document !== 'undefined') document.documentElement.lang = LOCALE

/** Labels are read once, as modules load, so a new language takes a reload. */
export function switchLang(l: Lang) {
  localStorage.setItem(KEY, l)
  location.reload()
}

/** Translates a template; the Chinese text, with {0} for the values, is the key. */
export function tr(parts: TemplateStringsArray, ...values: unknown[]): string {
  const key = parts.reduce((s, p, i) => `${s}{${i - 1}}${p}`)
  const text = lang === 'zh' ? key : (WORDS[key]?.[lang === 'ja' ? 0 : 1] ?? key)
  return text.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)]))
}
