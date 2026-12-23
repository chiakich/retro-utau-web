import { tr } from './i18n'
import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '98.css'
import '@fontsource/cascadia-mono/latin-400.css'
import './ui/style.css'
import { Desktop } from './ui/Desktop'
import { keepOffline } from './ui/offline'

class BlueScreen extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="bsod" onClick={() => location.reload()}>
        <p><mark>Retro UTAU</mark></p>
        <p>{tr`發生嚴重錯誤：${this.state.error.message}`}</p>
        <p>{tr`* 你的專案有自動存檔，重新載入後會回來。`}</p>
        <p>{tr`按一下滑鼠重新載入 _`}</p>
      </div>
    )
  }
}

// iOS zooms into fields with small text and stays there; it still lets people zoom by hand.
if (/iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) {
  document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
} else if (/Android/.test(navigator.userAgent)) {
  // The layout shrinks above the keyboard, so the lyric being typed stays in view.
  document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content')
}
void keepOffline().catch(() => {})

createRoot(document.getElementById('root')!).render(<BlueScreen><Desktop /></BlueScreen>)
