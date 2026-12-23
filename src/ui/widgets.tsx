import { SMALL, TOUCH } from '../device'
import { lang, tr } from '../i18n'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { closeWin, focusWin, moveWin, openWin, useStore, type Win } from '../state/store'
import { Icon, type IconName } from './icons'

export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="field-row">
      <input type="checkbox" id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
    </div>
  )
}

export function Field({ label, children, width = lang === 'ja' ? 106 : 88 }: { label: string; children: ReactNode; width?: number }) {
  return (
    <label className="field">
      <span style={{ minWidth: width }}>{label}</span>
      {children}
    </label>
  )
}

/** Text that is a number or blank; `undefined` means blank. */
export function Num({ value, onChange, width = 64, placeholder, min, max }: {
  value: number | undefined; onChange: (v: number | undefined) => void; width?: number; placeholder?: string; min?: number; max?: number
}) {
  const show = (v: number | undefined) => (v === undefined ? '' : String(Math.round(v * 1000) / 1000))
  const [text, setText] = useState(show(value))
  const last = useRef(value)
  if (value !== last.current) {
    last.current = value
    if (Number.parseFloat(text) !== value) setText(show(value))
  }
  return (
    <input
      type="text" inputMode="decimal" style={{ width }} value={text} placeholder={placeholder}
      onChange={(e) => {
        const s = e.target.value.normalize('NFKC')
        setText(s)
        const v = Number(s)
        if (s.trim() === '') onChange((last.current = undefined))
        else if (Number.isFinite(v)) onChange((last.current = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))))
      }}
      onBlur={() => setText(show(last.current))}
    />
  )
}

export function Tabs({ tabs }: { tabs: { label: string; body: ReactNode }[] }) {
  const [at, setAt] = useState(0)
  return (
    <section>
      <menu role="tablist">
        {tabs.map((t, i) => (
          <li key={t.label} role="tab" aria-selected={i === at}>
            <a href="#" onClick={(e) => { e.preventDefault(); setAt(i) }}>{t.label}</a>
          </li>
        ))}
      </menu>
      <div className="window" role="tabpanel"><div className="window-body">{tabs[at].body}</div></div>
    </section>
  )
}

export type MenuItem =
  | '-'
  | { label: string; key?: string; run?: () => void; checked?: boolean; radio?: boolean; disabled?: boolean; items?: MenuItem[]; icon?: IconName }

export function MenuList({ items, onDone, style, sub }: { items: MenuItem[]; onDone: () => void; style?: React.CSSProperties; sub?: boolean }) {
  const [open, setOpen] = useState(-1)
  const ref = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | 'inside'>({ left: 0, top: 0 })
  useLayoutEffect(() => {
    if (!sub) return
    const r = ref.current!.getBoundingClientRect()
    const p = ref.current!.parentElement!.getBoundingClientRect()
    const left = p.right + r.width <= innerWidth ? p.right : p.left - r.width
    setAt(left < 0 ? 'inside' : { left, top: Math.max(0, Math.min(p.top - 3, innerHeight - r.height - 2)) })
  }, [sub])
  const inside = at === 'inside'
  return (
    <ul ref={ref} className={sub ? (inside ? 'menu-list inside' : 'menu-list sub') : 'menu-list'} role="menu" style={sub ? (inside ? undefined : at) : style} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        it === '-' ? <li key={i} className="sep" role="separator" /> : (
          <li
            key={i} role="menuitem" aria-disabled={it.disabled} className={open === i ? 'open' : ''}
            // A finger enters where it taps; closing another submenu then would move this item away.
            onPointerEnter={(e) => e.pointerType !== 'touch' && setOpen(it.items ? i : -1)}
            onClick={(e) => {
              e.stopPropagation()
              if (it.disabled) return
              if (it.items) return setOpen(TOUCH && open === i ? -1 : i)
              onDone()
              it.run?.()
            }}
          >
            <span className="mark">{it.icon ? <Icon name={it.icon} /> : it.checked ? (it.radio ? '●' : '✓') : ''}</span>
            <span className="text">{it.label}</span>
            <span className="key">{it.key}</span>
            {it.items && <span className="arrow">▶</span>}
            {it.items && open === i && !it.disabled && <MenuList items={it.items} onDone={onDone} sub />}
          </li>
        ),
      )}
    </ul>
  )
}

export function MenuBar({ menus }: { menus: { label: string; items: () => MenuItem[] }[] }) {
  const [open, setOpen] = useState(-1)
  useEffect(() => {
    if (open < 0) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.menu-bar')) setOpen(-1)
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <nav className="menu-bar">
      {menus.map((m, i) => (
        <div key={m.label} className={open === i ? 'menu open' : 'menu'}>
          <span onPointerDown={() => setOpen(open === i ? -1 : i)} onPointerEnter={(e) => e.pointerType !== 'touch' && open >= 0 && setOpen(i)}>{SMALL ? m.label.replace(/\([A-Z]\)$/, '') : m.label}</span>
          {open === i && <MenuList items={m.items()} onDone={() => setOpen(-1)} style={{ left: 0, top: '100%' }} />}
        </div>
      ))}
    </nav>
  )
}

let showPopup: ((p: { x: number; y: number; items: MenuItem[] } | undefined) => void) | undefined
export const popup = (x: number, y: number, items: MenuItem[]) => showPopup?.({ x, y, items })

export function PopupHost() {
  const [p, setP] = useState<{ x: number; y: number; items: MenuItem[] }>()
  const ref = useRef<HTMLDivElement>(null)
  showPopup = setP
  useEffect(() => {
    if (!p) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setP(undefined)
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', close)
    }
  }, [p])
  useLayoutEffect(() => {
    const el = ref.current
    const list = el?.firstElementChild
    if (!p || !el || !list) return
    const r = list.getBoundingClientRect()
    el.style.left = `${Math.max(0, Math.min(p.x, innerWidth - r.width - 2))}px`
    el.style.top = `${Math.max(0, p.y + r.height > innerHeight ? p.y - r.height : p.y)}px`
  }, [p])
  return p ? <div ref={ref} className="popup" style={{ left: p.x, top: p.y }}><MenuList items={p.items} onDone={() => setP(undefined)} /></div> : null
}

/** Starts a pointer drag that reports movement until release. */
export function drag(e: React.PointerEvent, move: (dx: number, dy: number) => void, done?: () => void) {
  const { clientX, clientY } = e
  const onMove = (ev: PointerEvent) => move(ev.clientX - clientX, ev.clientY - clientY)
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    done?.()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

export function WinFrame({ win, active }: { win: Win; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const r = ref.current!.getBoundingClientRect()
    const below = r.bottom - (innerHeight - 32)
    if (below > 0) moveWin(win.id, win.x, Math.max(0, win.y - below))
    // On a phone a focused field brings up the keyboard over the window.
    const first = ref.current?.querySelector<HTMLElement>(TOUCH ? '[data-autofocus], .window-body button' : '[data-autofocus], .window-body input:not([type=checkbox]), .window-body button')
    first?.focus()
    if (first instanceof HTMLInputElement) first.select()
  }, [])
  return (
    <>
      {win.modal && <div className="modal-shade" style={{ zIndex: win.z }} />}
      <div
        ref={ref} role="dialog" aria-label={win.title} className={`window floating${win.resizable ? ' resizable' : ''} ${win.className ?? ''}`}
        style={{ left: win.x, top: win.y, zIndex: win.z, width: win.resizable?.w ?? win.width, height: win.resizable?.h }}
        onPointerDownCapture={() => !active && focusWin(win.id)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') closeWin(win.id)
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) ref.current?.querySelector<HTMLButtonElement>('button.default')?.click()
        }}
      >
        <div
          className={active ? 'title-bar' : 'title-bar inactive'}
          onPointerDown={(e) => {
            if ((e.target as Element).closest('button')) return
            const { x, y } = win
            drag(e, (dx, dy) => moveWin(win.id, Math.max(-200, Math.min(innerWidth - 60, x + dx)), Math.max(0, Math.min(innerHeight - 50, y + dy))))
          }}
        >
          <div className="title-bar-text">{win.icon && <Icon name={win.icon as IconName} />}{win.title}</div>
          <div className="title-bar-controls"><button aria-label="Close" onClick={() => closeWin(win.id)} /></div>
        </div>
        <div className="window-body">{win.body}</div>
      </div>
    </>
  )
}

export function WinHost() {
  const wins = useStore((s) => s.wins)
  const top = Math.max(...wins.map((w) => w.z), 0)
  return wins.map((w) => <WinFrame key={w.id} win={w} active={w.z === top} />)
}

export function Buttons({ children }: { children: ReactNode }) {
  return <div className="buttons">{children}</div>
}

/** A Windows message box; resolves with the index of the button, or -1 when closed. */
export function msgBox(text: string, opts: { title?: string; icon?: IconName; buttons?: string[] } = {}): Promise<number> {
  const { title = 'Retro UTAU', icon = 'info', buttons = [tr`確定`] } = opts
  return new Promise((resolve) => {
    const id = openWin({
      title, modal: true, width: 340,
      body: (
        <OnUnmount run={() => resolve(-1)}>
          <div className="msgbox"><Icon name={icon} size={32} /><p>{text}</p></div>
          <Buttons>
            {buttons.map((b, i) => (
              <button key={b} className={i === 0 ? 'default' : ''} data-autofocus={i === 0 || undefined} onClick={() => { resolve(i); closeWin(id) }}>{b}</button>
            ))}
          </Buttons>
        </OnUnmount>
      ),
    })
  })
}

export function OnUnmount({ run, children }: { run: () => void; children: ReactNode }) {
  useEffect(() => () => run(), [])
  return children
}

export function askNumber(title: string, label: string, value: number, unit = ''): Promise<number | undefined> {
  return new Promise((resolve) => {
    let v: number | undefined = value
    const id = openWin({
      title, modal: true, width: 260,
      body: (
        <OnUnmount run={() => resolve(undefined)}>
          <Field label={label}><Num value={value} onChange={(x) => (v = x)} /> {unit}</Field>
          <Buttons>
            <button className="default" onClick={() => { resolve(v); closeWin(id) }}>{tr`確定`}</button>
            <button onClick={() => closeWin(id)}>{tr`取消`}</button>
          </Buttons>
        </OnUnmount>
      ),
    })
  })
}

export function askText(title: string, label: string, value = ''): Promise<string | undefined> {
  return new Promise((resolve) => {
    let v = value
    const id = openWin({
      title, modal: true, width: 280,
      body: (
        <OnUnmount run={() => resolve(undefined)}>
          <Field label={label} width={48}><input type="text" defaultValue={value} style={{ flex: 1 }} onChange={(e) => (v = e.target.value)} /></Field>
          <Buttons>
            <button className="default" onClick={() => { resolve(v); closeWin(id) }}>{tr`確定`}</button>
            <button onClick={() => closeWin(id)}>{tr`取消`}</button>
          </Buttons>
        </OnUnmount>
      ),
    })
  })
}
