import { useEffect, useState } from 'react'
import { TOUCH } from '../device'
import { LOCALE, tr } from '../i18n'
import { closeWin, focusWin, set, useStore } from '../state/store'
import { fileDemo, MENUS, onKey, openDropped, restoreBacking, restoreBank, showAbout, showBanks, showHelp } from './actions'
import { readDrop } from './files'
import { Icon, type IconName } from './icons'
import { MainWindow } from './MainWindow'
import { MenuList, PopupHost, WinHost, type MenuItem } from './widgets'

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 5000)
    return () => clearInterval(t)
  }, [])
  return <div className="clock">{now.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' })}</div>
}

function Taskbar() {
  const { wins, mainMinimized, project } = useStore()
  const [start, setStart] = useState(false)
  useEffect(() => {
    if (!start) return
    const close = (e: Event) => !(e.target as Element).closest('.start') && setStart(false)
    window.addEventListener('pointerdown', close, true)
    return () => window.removeEventListener('pointerdown', close, true)
  }, [start])
  const show = () => set({ mainMinimized: false })
  const items: MenuItem[] = [
    { label: 'Retro UTAU', icon: 'app', run: show },
    { label: tr`範例`, icon: 'open', items: [{ label: 'さくらさくら', run: () => { show(); void fileDemo() } }] },
    { label: tr`工具`, icon: 'props', items: MENUS.find((m) => m.label === tr`工具(T)`)!.items() },
    { label: tr`音源管理`, icon: 'voice', run: showBanks },
    '-',
    { label: tr`說明`, icon: 'help', run: showHelp },
    { label: tr`關於`, icon: 'info', run: showAbout },
  ]
  const top = Math.max(...wins.map((w) => w.z), 0)
  return (
    <div className="taskbar">
      <div className="start">
        <button className={start ? 'start-button on' : 'start-button'} onClick={() => setStart(!start)}><Icon name="flag" /><b>{tr`開始`}</b></button>
        {start && (
          <div className="start-menu window">
            <div className="start-side"><b>Retro</b> UTAU</div>
            <MenuList items={items} onDone={() => setStart(false)} />
          </div>
        )}
      </div>
      <div className="tasks">
        <button className={!mainMinimized && !wins.length ? 'task on' : 'task'} onClick={() => set({ mainMinimized: !mainMinimized })}><Icon name="app" /><span>{project.name} - Retro UTAU</span></button>
        {wins.map((w) => (
          <button key={w.id} className={w.z === top ? 'task on' : 'task'} onClick={() => focusWin(w.id)} onAuxClick={() => closeWin(w.id)}>
            {w.icon && <Icon name={w.icon as IconName} />}<span>{w.title}</span>
          </button>
        ))}
      </div>
      <Clock />
    </div>
  )
}

const SHORTCUTS: [IconName, string, () => void][] = [
  ['app', 'Retro UTAU', () => set({ mainMinimized: false })],
  ['voice', tr`音源管理`, showBanks],
  ['help', tr`操作說明`, showHelp],
]

export function Desktop() {
  const mainMinimized = useStore((s) => s.mainMinimized)
  const [over, setOver] = useState(false)
  useEffect(() => {
    void restoreBank()
    void restoreBacking()
    window.addEventListener('keydown', onKey)
    const warn = (e: BeforeUnloadEvent) => useStore.getState().dirty && e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', warn)
    }
  }, [])
  return (
    <div
      className="desktop"
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={(e) => e.relatedTarget === null && setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void readDrop(e.dataTransfer).then(openDropped) }}
    >
      <div className="screen">
        {SHORTCUTS.map(([icon, label, run]) => (
          <button key={label} className="shortcut" onDoubleClick={run} onClick={() => TOUCH && run()}><Icon name={icon} size={32} /><span>{label}</span></button>
        ))}
        {/* Hidden, not unmounted, so scroll and zoom survive minimizing. */}
        <div style={{ display: mainMinimized ? 'none' : 'contents' }}><MainWindow /></div>
        <WinHost />
      </div>
      <Taskbar />
      <PopupHost />
      {over && <div className="drop">{tr`放開以開啟 .ust、.mid、音檔，或安裝音源（zip／資料夾）`}</div>}
    </div>
  )
}
