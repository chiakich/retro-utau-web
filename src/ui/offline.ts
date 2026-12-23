import { tr } from '../i18n'
import { setStatus } from '../state/store'

/** Keeps the app in the browser. A new version waits until every tab of the old one is closed. */
export async function keepOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  const updating = !!navigator.serviceWorker.controller
  reg.addEventListener('updatefound', () => {
    const w = reg.installing
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && updating) setStatus(tr`有新版本，關掉所有 Retro UTAU 分頁再開就會更新`)
    })
  })
}
