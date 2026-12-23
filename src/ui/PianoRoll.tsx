import { SMALL, TOUCH } from '../device'
import { tr } from '../i18n'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { overlay, place, moveNotes, resizeNote, splitNote, totalTicks } from '../core/edit'
import { withDefaults } from '../core/defaults'
import { defaults } from '../state/defaults'
import { bendAt, clearBend, drawBend, smoothBend, type PitchPos } from '../core/mode1'
import { firstPointY, isBlackKey, mode2Cents, toneName } from '../core/pitch'
import { PEAK_MS, songMap } from '../core/song'
import { envelopePoints, layout } from '../core/timing'
import { isRest, newId, type Mode2Pitch, type Note, type PitchShape } from '../core/types'
import { beep as sound, position } from '../engine/player'
import { commitNotes, editNotes, get, select, set, setView, useStore } from '../state/store'
import { options } from '../state/options'
import { updateTrack, useTrack } from '../state/track'
import { noteMenu, showBanks, showTrack, trackMenu } from './actions'
import { popup } from './widgets'

const KEY_W = SMALL ? 56 : 96
const BLACK_W = SMALL ? 26 : 48
const RULER_H = 28
const ROW_HEIGHTS = [14, 18, 24, 32]
const TOP = 107
const LOW = 24
const EDGE = TOUCH ? 16 : 6
const GRAB = TOUCH ? 14 : 5
/** The backing track's waveform along the bottom. */
const STRIP = 44
const LONG_PRESS_MS = 500
const FONT = '12px "Cubic 11", "Fusion Pixel 98", sans-serif'

const noteColor = (selected: boolean, ok: unknown) => (selected ? '#ff40ff' : ok ? '#00c0ff' : '#c8c8c8')

const beep = (tone: number) => get().view.keySound && sound(tone)

type Gesture =
  | { kind: 'move'; base: Note[]; ids: Set<number>; grabAt: number; x: number; tone: number; lastTone: number }
  | { kind: 'resize'; base: Note[]; id: number; at: number; end: number; x: number }
  | { kind: 'draw'; base: Note[]; at: number; max: number; note: Note }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; keep: Set<number> }
  | { kind: 'range'; from: number }
  | { kind: 'track'; x: number; offset: number; msPerPx: number }
  | { kind: 'pan'; x: number; y: number; left: number; top: number }
  | { kind: 'bend'; notes: Note[]; from: PitchPos; last: PitchPos; x: number; y: number; base: Note[]; drawn: boolean }
  | { kind: 'point'; base: Note[]; id: number; point: number; x: number; y: number; pitch: Mode2Pitch; msPerPx: number; free: boolean }


/** Moves one pitch point; the points around it stay where they are. */
export function movePoint(p: Mode2Pitch, i: number, dx: number, dy: number, freeStart: boolean): Mode2Pitch {
  const segs = p.segs.map((s) => ({ ...s }))
  const r = (v: number) => Math.round(v * 10) / 10
  if (i === 0) {
    const d = Math.min(dx, segs[0].w)
    segs[0].w = r(segs[0].w - d)
    return { x: r(p.x + d), y: freeStart ? r(p.y + dy) : p.y, segs }
  }
  const d = Math.max(-segs[i - 1].w, Math.min(dx, segs[i]?.w ?? Infinity))
  segs[i - 1].w = r(segs[i - 1].w + d)
  if (segs[i]) {
    segs[i].w = r(segs[i].w - d)
    segs[i - 1].y = r(segs[i - 1].y + dy)
  }
  return { ...p, segs }
}

export function addPoint(p: Mode2Pitch, ms: number, y: number): Mode2Pitch {
  if (ms < p.x) return { ...p, x: ms, segs: [{ w: p.x - ms, y: p.segs.length ? p.y : 0, m: '' }, ...p.segs] }
  let x = p.x
  for (let i = 0; i < p.segs.length; i++) {
    const s = p.segs[i]
    if (ms < x + s.w) {
      return { ...p, segs: [...p.segs.slice(0, i), { w: ms - x, y, m: s.m }, { ...s, w: x + s.w - ms }, ...p.segs.slice(i + 1)] }
    }
    x += s.w
  }
  const last = p.segs.length - 1
  return { ...p, segs: [...p.segs.map((s, i) => (i === last ? { ...s, y } : s)), { w: ms - x, y: 0, m: '' }] }
}

export function removePoint(p: Mode2Pitch, i: number): Mode2Pitch | undefined {
  if (p.segs.length < 2) return undefined
  if (i === 0) return { ...p, x: p.x + p.segs[0].w, segs: p.segs.slice(1) }
  if (i === p.segs.length) return { ...p, segs: p.segs.slice(0, -1).map((s, k, a) => (k === a.length - 1 ? { ...s, y: 0 } : s)) }
  const segs = [...p.segs]
  segs.splice(i - 1, 2, { ...segs[i], w: segs[i - 1].w + segs[i].w })
  return { ...p, segs }
}

// Safari moves the caret of a removed field to the nearest text it finds, and scrolls the score there.
const dropCaret = () => () => getSelection()?.removeAllRanges()

export function PianoRoll() {
  const { project, selection, view, tool, playing, mtc, bank, bankRev } = useStore()
  const scroller = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<Gesture | undefined>(undefined)
  const hover = useRef<number | undefined>(undefined)
  const hbar = useRef<HTMLDivElement>(null)
  const vbar = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Note[]>()
  const [size, setSize] = useState({ w: 800, h: 400 })
  const [editing, setEditing] = useState<number>()
  const notes = draft ?? project.notes
  const { zoom, rowH } = view

  // bankRev: the bank is edited in place by the oto editor.
  const laid = useMemo(() => layout(notes, project.tempo, bank), [notes, project.tempo, bank, bankRev])
  const placed = useMemo(() => place(notes), [notes])
  const map = useMemo(() => songMap(laid.tl, project.tempo), [laid, project.tempo])
  const track = useTrack((s) => s.track)
  const strip = track ? STRIP : 0
  const endTick = Math.max(totalTicks(notes), track ? map.tickAt(track.offset + track.buffer.duration * 1000) : 0)
  const contentW = KEY_W + ((endTick + 480 * 32) * zoom) / 480
  const contentH = RULER_H + (TOP - LOW + 1) * rowH + strip
  const bar = view.beats * 480

  const geom = useCallback(() => {
    const el = scroller.current!
    return {
      xOf: (tick: number) => KEY_W + (tick * zoom) / 480 - el.scrollLeft,
      yOf: (tone: number) => RULER_H + (TOP - tone) * rowH - el.scrollTop,
      tickAt: (x: number) => ((x - KEY_W + el.scrollLeft) * 480) / zoom,
      toneAt: (y: number) => TOP - Math.floor((y - RULER_H + el.scrollTop) / rowH),
    }
  }, [zoom, rowH])

  const pointsOf = useCallback((i: number) => {
    const n = notes[i]
    if (!n?.pitch || isRest(n)) return []
    const { xOf, yOf } = geom()
    const t = laid.tl[i]
    const px = (ms: number) => xOf(placed[i].at) + (ms * t.tempo * zoom) / 60000
    const py = (y: number) => yOf(n.tone) + rowH / 2 - (y / 10) * rowH
    let x = n.pitch.x
    const out = [{ x: px(x), y: py(firstPointY(laid.tl, i)) }]
    for (const s of n.pitch.segs) out.push({ x: px((x += s.w)), y: py(s.y) })
    return out
  }, [notes, laid, placed, geom, zoom, rowH])

  const draw = useCallback(() => {
    const cv = canvas.current
    const el = scroller.current
    if (!cv || !el) return
    const { w, h } = size
    const dpr = window.devicePixelRatio || 1
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
    }
    const g = cv.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.font = FONT
    g.textBaseline = 'middle'
    const { xOf, yOf, tickAt, toneAt } = geom()
    const vline = (x: number, y0: number, y1: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x), y0, 1, y1 - y0) }

    const hi = Math.min(TOP, toneAt(RULER_H))
    const lo = Math.max(LOW, toneAt(h))
    for (let t = hi; t >= lo; t--) {
      const y = yOf(t)
      g.fillStyle = isBlackKey(t) ? '#e0e0e0' : '#ffffff'
      g.fillRect(KEY_W, y, w - KEY_W, rowH)
      g.fillStyle = t % 12 === 0 ? '#000000' : '#909090'
      g.fillRect(KEY_W, y + rowH - 1, w - KEY_W, 1)
    }
    const from = Math.max(0, tickAt(KEY_W))
    const to = tickAt(w)
    for (let t = Math.floor(from / 480) * 480; t <= to; t += 480) vline(xOf(t), RULER_H, h, t % bar ? '#8080ff' : '#ff40ff')

    g.save()
    g.beginPath()
    g.rect(KEY_W, RULER_H, w - KEY_W, h - RULER_H)
    g.clip()
    const visible: number[] = []
    placed.forEach((p, i) => {
      if (p.at + p.note.length >= from - 960 && p.at <= to + 960) visible.push(i)
    })
    for (const i of visible) {
      const { note, at } = placed[i]
      const x = Math.round(xOf(at))
      const x1 = Math.round(xOf(at + note.length))
      const y = Math.round(yOf(note.tone))
      const sel = selection.has(note.id)
      if (isRest(note)) {
        if (!view.showRests && !sel) continue
        g.strokeStyle = '#808080'
        g.fillStyle = sel ? '#808080' : '#ffffff'
        g.fillRect(x, y, x1 - x, rowH - 1)
        g.strokeRect(x + 0.5, y + 0.5, x1 - x - 1, rowH - 2)
        g.fillStyle = sel ? '#ffffff' : '#808080'
        g.fillText('R', x + 4, y + rowH / 2)
        if (note.label) {
          g.fillStyle = '#000080'
          g.fillText(note.label, x + 1, y - rowH / 2)
        }
        continue
      }
      const ok = !bank || laid.phones[i]
      g.fillStyle = '#000'
      g.fillRect(x, y, x1 - x, rowH - 1)
      g.fillStyle = noteColor(sel, ok)
      g.fillRect(x + 1, y + 1, x1 - x - 2, rowH - 3)
      if (note.label || view.showParams) {
        const parts: (string | number | false | undefined)[] = [note.label]
        if (view.showParams) {
          parts.push(
            note.velocity !== undefined && `V${note.velocity}`, note.intensity !== undefined && `I${note.intensity}`,
            note.modulation !== undefined && `M${note.modulation}`, note.flags,
          )
        }
        g.fillStyle = '#000080'
        g.fillText(parts.filter(Boolean).join(' '), x + 1, y - rowH / 2)
      }
    }
    if (view.showEnvelope) {
      g.strokeStyle = '#008000'
      g.fillStyle = 'rgba(0,160,0,.12)'
      for (const i of visible) {
        const p = laid.phones[i]
        if (!p || p.length <= 0) continue
        const pxMs = (p.tempo * zoom) / 60000
        const x0 = xOf(placed[i].at) - p.pre * pxMs
        const y1 = yOf(p.note.tone) + rowH * 2 - 2
        g.beginPath()
        envelopePoints(p.envelope, p.length).forEach(([ms, v], k) => {
          const y = y1 - (Math.min(v, 200) / 100) * (rowH - 4)
          if (k) g.lineTo(x0 + ms * pxMs, y)
          else g.moveTo(x0 + ms * pxMs, y)
        })
        g.stroke()
        g.fill()
      }
    }
    // First the traced Mode1 curves, then the pitch in use on top.
    for (const trace of view.showPitch ? (project.mode2 && view.trace ? [true, false] : [false]) : []) {
      const mode2 = project.mode2 && !trace
      g.lineWidth = trace ? 2 : 1.25
      for (const i of visible) {
        const { note, at } = placed[i]
        if (isRest(note) || (trace && !note.pitchBend)) continue
        g.strokeStyle = trace ? '#808080' : selection.has(note.id) ? '#ff0000' : '#0000ff'
        const t = laid.tl[i]
        const msPx = 60000 / (t.tempo * zoom)
        const x0 = xOf(at)
        const lead = i > 0 && !isRest(notes[i - 1]) ? 0 : Math.min(0, (mode2 ? note.pitch?.x : note.pbStart) ?? 0)
        g.beginPath()
        for (let ms = lead, first = true; ; ms += msPx * 2) {
          const end = ms >= t.dur - 0.01
          const m = end ? t.dur - 0.01 : ms
          const cents = mode2 ? mode2Cents(laid.tl, i, t.start + m) : note.tone * 100 + bendAt(note, t.tempo, m)
          const y = yOf(cents / 100) + rowH / 2
          if (first) g.moveTo(x0 + m / msPx, y)
          else g.lineTo(x0 + m / msPx, y)
          first = false
          if (end) break
        }
        g.stroke()
        if (tool !== 'pitch' || !mode2) continue
        for (const p of pointsOf(i)) {
          g.fillStyle = '#e00000'
          g.fillRect(Math.round(p.x) - 3, Math.round(p.y) - 3, 7, 7)
          g.fillStyle = '#fff'
          g.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 5, 5)
        }
      }
      g.lineWidth = 1
    }
    // Lyrics go over the pitch lines, on a patch of the note's colour: a line through "- ま" reads as a dash.
    for (const i of visible) {
      const { note, at } = placed[i]
      if (isRest(note)) continue
      const ok = !bank || laid.phones[i]
      const x = Math.round(xOf(at))
      const y = Math.round(yOf(note.tone))
      g.save()
      g.beginPath()
      g.rect(x + 1, y + 1, xOf(at + note.length) - x - 2, rowH - 3)
      g.clip()
      g.fillStyle = noteColor(selection.has(note.id), ok)
      g.fillRect(x + 3, y + 2, g.measureText(note.lyric).width + 3, rowH - 5)
      g.fillStyle = !ok ? '#d00000' : selection.has(note.id) ? '#000080' : '#000'
      g.fillText(note.lyric, x + 4, y + rowH / 2)
      g.restore()
    }
    const mq = gesture.current
    if (mq?.kind === 'marquee') {
      g.setLineDash([2, 2])
      g.strokeStyle = '#000'
      g.strokeRect(Math.min(mq.x0, mq.x1) + 0.5, Math.min(mq.y0, mq.y1) + 0.5, Math.abs(mq.x1 - mq.x0), Math.abs(mq.y1 - mq.y0))
      g.setLineDash([])
    }
    if (track) {
      const y = h - STRIP
      g.fillStyle = 'rgba(192,192,192,.92)'
      g.fillRect(KEY_W, y, w - KEY_W, STRIP)
      g.fillStyle = '#808080'
      g.fillRect(KEY_W, y, w - KEY_W, 1)
      g.fillStyle = track.muted ? '#909090' : '#000080'
      const peakAt = (x: number) => (map.msAt(tickAt(x)) - track.offset) / PEAK_MS
      for (let x = KEY_W, a = peakAt(KEY_W); x < w; x++) {
        const b = peakAt(x + 1)
        let v = 0
        for (let k = Math.max(0, Math.floor(a)); k < Math.max(b, Math.floor(a) + 1) && k < track.peaks.length; k++) v = Math.max(v, track.peaks[k])
        const half = v * (STRIP / 2 - 3)
        if (b > 0 && a < track.peaks.length) g.fillRect(x, y + STRIP / 2 - half, 1, Math.max(1, half * 2))
        a = b
      }
      const text = track.muted ? tr`${track.name}（靜音）` : track.name
      g.fillStyle = 'rgba(192,192,192,.85)'
      g.fillRect(KEY_W + 1, y + 2, g.measureText(text).width + 6, 14)
      g.fillStyle = '#000'
      g.fillText(text, KEY_W + 4, y + 9)
    }
    const pos = position()
    if (pos !== undefined && pos >= 0) vline(xOf(map.tickAt(pos)), RULER_H, h, '#ff0000')
    g.restore()

    for (let t = hi; t >= lo; t--) {
      const y = Math.round(yOf(t))
      g.fillStyle = '#fff'
      g.fillRect(0, y, KEY_W, rowH)
      g.fillStyle = '#404040'
      if (isBlackKey(t)) {
        g.fillRect(0, y, BLACK_W, rowH)
        g.fillRect(BLACK_W, y + Math.floor(rowH / 2), KEY_W - BLACK_W, 1)
      } else if (t % 12 === 0 || t % 12 === 5) g.fillRect(0, y + rowH - 1, KEY_W, 1)
      const hot = t === hover.current
      if (hot) {
        g.fillStyle = '#e8e8e8'
        g.fillRect(KEY_W - 28, y + 1, 27, rowH - 2)
      }
      if (hot || t % 12 === 0) {
        g.fillStyle = hot ? '#0000ff' : '#000'
        g.fillText(toneName(t), KEY_W - 25, y + rowH / 2 + (isBlackKey(t) ? 0 : 1))
      }
    }
    vline(KEY_W - 1, RULER_H, h, from ? '#000' : '#ff40ff')

    g.fillStyle = '#fff'
    g.fillRect(KEY_W, 0, w - KEY_W, RULER_H)
    g.fillStyle = '#c0c0c0'
    g.fillRect(0, 0, KEY_W, RULER_H)
    g.fillStyle = '#808080'
    g.fillRect(0, 0, w, 1)
    g.fillRect(0, RULER_H - 1, w, 1)
    vline(0, 0, RULER_H, '#808080')
    vline(KEY_W - 1, 0, RULER_H, '#808080')
    const label = (text: string, x: number, y: number, x0: number, x1: number) => {
      g.save()
      g.beginPath()
      g.rect(x0, 0, x1 - x0, RULER_H)
      g.clip()
      g.fillText(text, x, y)
      g.restore()
    }
    g.fillStyle = '#0000ff'
    label(bank?.info.name ?? tr`選擇音源`, 3, 9, 1, KEY_W - 2)
    g.fillStyle = '#000'
    for (let t = Math.floor(from / bar) * bar; t <= to; t += bar) label(String(t / bar), Math.round(xOf(t)) + 3, 9, KEY_W, w)
    const tempoAt = (tick: number, bpm: number, color: string) => {
      g.fillStyle = color
      label(bpm.toFixed(2), Math.round(xOf(tick)) + 3, 21, KEY_W, w)
    }
    tempoAt(0, project.tempo, '#0000ff')
    for (const i of visible) if (notes[i].tempo) tempoAt(placed[i].at, notes[i].tempo!, '#ff0000')
  }, [size, geom, view, zoom, rowH, placed, laid, notes, selection, bank, project.mode2, project.tempo, tool, pointsOf, map, track, bar])

  useLayoutEffect(draw, [draw])

  useEffect(() => {
    void document.fonts.load(FONT, 'あ歌R').then(() => draw())
  }, [])

  useEffect(() => {
    const el = scroller.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    el.scrollTop = (TOP - 72) * get().view.rowH - 60
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    // Wipes the playhead left by the last frame.
    if (!playing && !mtc) return draw()
    let raf = 0
    let idle = false
    const loop = () => {
      raf = requestAnimationFrame(loop)
      if (position() === undefined) {
        if (!idle) draw()
        idle = true
        return
      }
      idle = false
      const el = scroller.current
      const pos = position()
      if (el && pos !== undefined && (mtc || get().view.followPlayback)) {
        const x = (Math.max(0, map.tickAt(pos)) * zoom) / 480
        const span = el.clientWidth - KEY_W
        if (x < el.scrollLeft || x > el.scrollLeft + span * 0.9) el.scrollLeft = Math.max(0, x - span * 0.1)
      }
      draw()
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, mtc, draw, map, zoom])

  useEffect(() => {
    const el = scroller.current!
    // React's wheel listener is passive, which cannot stop the browser's own zoom.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const { zoom: z } = get().view
      const next = Math.max(16, Math.min(480, z * Math.exp(-e.deltaY * 0.005)))
      const px = e.clientX - el.getBoundingClientRect().left - KEY_W
      const beat = (el.scrollLeft + px) / z
      setView({ zoom: next })
      requestAnimationFrame(() => (el.scrollLeft = beat * next - px))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const reveal = (e: Event) => {
      const id = (e as CustomEvent<{ id: number; edit?: boolean }>).detail
      const p = place(get().project.notes).find((x) => x.note.id === id.id)
      const el = scroller.current
      if (!p || !el) return
      const { zoom: z, rowH: r } = get().view
      const x = (p.at * z) / 480
      const y = (TOP - p.note.tone) * r
      if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - KEY_W - 60) el.scrollLeft = Math.max(0, x - 80)
      if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - RULER_H - r * 2) el.scrollTop = Math.max(0, y - el.clientHeight / 2)
      if (id.edit) setEditing(id.id)
    }
    const goto = (e: Event) => {
      if (scroller.current) scroller.current.scrollLeft = ((e as CustomEvent<number>).detail * get().view.zoom) / 480
    }
    window.addEventListener('roll:reveal', reveal)
    window.addEventListener('roll:goto', goto)
    return () => {
      window.removeEventListener('roll:reveal', reveal)
      window.removeEventListener('roll:goto', goto)
    }
  }, [])

  const at = (e: { clientX: number; clientY: number }) => {
    // Not the canvas: WebKit reports a sticky element late after a scroll.
    const r = scroller.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const hitNote = (x: number, y: number) => {
    const { tickAt, toneAt, xOf } = geom()
    const tick = tickAt(x)
    const tone = toneAt(y)
    const i = placed.findIndex((p) => tick >= p.at && tick < p.at + p.note.length && p.note.tone === tone && (view.showRests || !isRest(p.note)))
    if (i < 0) return undefined
    const x1 = xOf(placed[i].at + placed[i].note.length)
    const width = (placed[i].note.length * zoom) / 480
    return { i, note: placed[i].note, at: placed[i].at, edge: x > x1 - Math.min(EDGE, width / 3) }
  }

  const hitPoint = (x: number, y: number) => {
    // Only with the pitch tool: the points sit right on the edges used for resizing.
    if (tool !== 'pitch' || !view.showPitch || !project.mode2) return undefined
    let best: { i: number; point: number; d: number } | undefined
    notes.forEach((n, i) => {
      if (!n.pitch) return
      pointsOf(i).forEach((p, point) => {
        const d = Math.max(Math.abs(p.x - x), Math.abs(p.y - y))
        if (d <= GRAB && (!best || d < best.d)) best = { i, point, d }
      })
    })
    return best
  }

  /** Song time and absolute pitch under the pointer, for drawing Mode1 curves. */
  const pitchAt = (x: number, y: number): PitchPos | undefined => {
    const { tickAt } = geom()
    const tick = Math.max(0, tickAt(x))
    const i = placed.findLastIndex((p) => p.at <= tick)
    if (i < 0) return undefined
    const top = RULER_H - scroller.current!.scrollTop
    return { ms: laid.tl[i].start + ((tick - placed[i].at) / 480) * (60000 / laid.tl[i].tempo), cents: (TOP + 0.5 - (y - top) / rowH) * 100 }
  }

  const snapTick = (t: number, free: boolean, how: (v: number) => number = Math.round) => (free ? Math.round(t) : how(t / view.snap) * view.snap)

  /* fingers: two scroll and zoom, a double tap edits, a long press opens the menu */
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; zoom: number; beat: number; y: number; top: number } | undefined>(undefined)
  const tap = useRef<{ t: number; x: number; y: number; twice?: boolean } | undefined>(undefined)
  const press = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** Mouse events that browsers make up from touches are not wanted then. */
  const byFinger = useRef(false)

  const cancel = () => {
    clearTimeout(press.current)
    gesture.current = undefined
    setDraft(undefined)
  }
  const spread = () => {
    const [a, b] = [...fingers.current.values()]
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }
  /** Returns true when the touch is not for the tools. */
  const fingerDown = (e: React.PointerEvent) => {
    byFinger.current = e.pointerType === 'touch'
    if (!byFinger.current) return false
    const p = at(e)
    fingers.current.set(e.pointerId, p)
    if (fingers.current.size > 1) {
      cancel()
      tap.current = undefined
      const el = scroller.current!
      const s = spread()
      pinch.current = { dist: s.dist, zoom, beat: (el.scrollLeft + s.x - KEY_W) / zoom, y: s.y, top: el.scrollTop }
      return true
    }
    const before = tap.current
    const twice = !!before && !before.twice && e.timeStamp - before.t < 350 && Math.hypot(p.x - before.x, p.y - before.y) < 24
    tap.current = { t: e.timeStamp, ...p, twice }
    if (twice) return true
    const { clientX, clientY } = e
    clearTimeout(press.current)
    press.current = setTimeout(() => {
      cancel()
      tap.current = undefined
      openMenu({ clientX, clientY })
    }, LONG_PRESS_MS)
    return false
  }
  const fingerMove = (e: React.PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return false
    const p = at(e)
    fingers.current.set(e.pointerId, p)
    const t = tap.current
    if (t && Math.hypot(p.x - t.x, p.y - t.y) > 8) {
      clearTimeout(press.current)
      tap.current = undefined
    }
    const c = pinch.current
    if (!c) return t?.twice ?? false
    if (fingers.current.size < 2) return true
    const s = spread()
    // Below this the fingers only mean to scroll.
    const next = Math.abs(s.dist - c.dist) < 24 ? get().view.zoom : Math.max(16, Math.min(480, (c.zoom * s.dist) / c.dist))
    if (next !== get().view.zoom) setView({ zoom: next })
    requestAnimationFrame(() => {
      const el = scroller.current
      if (!el) return
      el.scrollLeft = c.beat * next - (s.x - KEY_W)
      el.scrollTop = c.top - (s.y - c.y)
    })
    return true
  }
  const fingerUp = (e: React.PointerEvent) => {
    clearTimeout(press.current)
    if (!fingers.current.delete(e.pointerId)) return false
    if (pinch.current) {
      if (!fingers.current.size) pinch.current = undefined
      return true
    }
    if (!tap.current?.twice) return false
    cancel()
    onDouble(e)
    return true
  }

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || fingerDown(e)) return
    setEditing(undefined)
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    const { x, y } = at(e)
    const { tickAt, toneAt } = geom()
    if (y < RULER_H) {
      if (x < KEY_W) return showBanks()
      gesture.current = { kind: 'range', from: tickAt(x) }
      canvas.current!.setPointerCapture(e.pointerId)
      return select(placed.filter((p) => tickAt(x) >= p.at && tickAt(x) < p.at + p.note.length).map((p) => p.note.id))
    }
    if (x < KEY_W) return beep(toneAt(y))
    canvas.current!.setPointerCapture(e.pointerId)
    if (track && y > size.h - STRIP) {
      gesture.current = { kind: 'track', x, offset: track.offset, msPerPx: map.msAt(tickAt(x + 1)) - map.msAt(tickAt(x)) }
      return
    }

    if (tool === 'pitch' && !project.mode2 && view.showPitch && !e.ctrlKey && !e.metaKey) {
      const p = pitchAt(x, y)
      const note = placed.find((q) => tickAt(x) >= q.at && tickAt(x) < q.at + q.note.length)?.note
      if (note && !selection.has(note.id)) select([note.id])
      if (p) gesture.current = { kind: 'bend', notes, from: p, last: p, x, y, base: notes, drawn: false }
      return
    }
    const pt = hitPoint(x, y)
    if (pt) {
      const n = notes[pt.i]
      gesture.current = {
        kind: 'point', base: notes, id: n.id, point: pt.point, x, y, pitch: n.pitch!, msPerPx: 60000 / (laid.tl[pt.i].tempo * zoom),
        free: pt.i === 0 || isRest(notes[pt.i - 1]),
      }
      if (!selection.has(n.id)) select([n.id])
      return
    }
    const hit = hitNote(x, y)
    if (hit && !(tool === 'pencil' && isRest(hit.note))) {
      const { note } = hit
      if (e.shiftKey && selection.size) {
        const idx = notes.flatMap((n, i) => (selection.has(n.id) ? [i] : []))
        return select(notes.slice(Math.min(idx[0], hit.i), Math.max(idx.at(-1)!, hit.i) + 1).map((n) => n.id))
      }
      if (e.ctrlKey || e.metaKey) {
        const s = new Set(selection)
        if (!s.delete(note.id)) s.add(note.id)
        return select(s)
      }
      if (hit.edge && tool !== 'pitch') {
        select([note.id])
        gesture.current = { kind: 'resize', base: notes, id: note.id, at: hit.at, end: hit.at + note.length, x }
        return
      }
      const ids = selection.has(note.id) ? selection : new Set([note.id])
      select(ids)
      if (tool !== 'pitch' && !isRest(note)) gesture.current = { kind: 'move', base: notes, ids, grabAt: hit.at, x, tone: toneAt(y), lastTone: 0 }
      return
    }
    if (tool === 'pencil') {
      const start = Math.max(0, snapTick(tickAt(x), e.altKey, Math.floor))
      const next = placed.find((p) => !isRest(p.note) && p.at > start)
      const max = (next?.at ?? Infinity) - start
      const length = Math.min(view.insertLength, max)
      const note = withDefaults({ id: newId(), length, lyric: options().lyric, tone: toneAt(y) }, defaults())
      gesture.current = { kind: 'draw', base: notes, at: start, max, note }
      select([note.id])
      beep(note.tone)
      return setDraft(overlay(notes, [{ at: start, note }]))
    }
    const keep = e.shiftKey || e.ctrlKey || e.metaKey ? new Set(selection) : new Set<number>()
    select(keep)
    if (byFinger.current) {
      const el = scroller.current!
      gesture.current = { kind: 'pan', x, y, left: el.scrollLeft, top: el.scrollTop }
      return
    }
    gesture.current = { kind: 'marquee', x0: x, y0: y, x1: x, y1: y, keep }
  }

  const onMove = (e: React.PointerEvent) => {
    if (fingerMove(e)) return
    const { x, y } = at(e)
    const { tickAt, toneAt } = geom()
    const g = gesture.current
    const cv = canvas.current!
    const tone = y > RULER_H ? toneAt(y) : undefined
    if (tone !== hover.current) {
      hover.current = tone
      draw()
    }
    if (!g) {
      const hit = x > KEY_W && y > RULER_H ? hitNote(x, y) : undefined
      cv.style.cursor = x < KEY_W || y < RULER_H ? 'default'
        : track && y > size.h - STRIP ? 'ew-resize'
        : hitPoint(x, y) ? 'move'
          : tool === 'pitch' && !project.mode2 ? 'crosshair'
          : hit && !(tool === 'pencil' && isRest(hit.note)) ? (hit.edge && tool !== 'pitch' ? 'ew-resize' : 'default')
            : tool === 'pencil' ? 'crosshair' : 'default'
      const status = x > KEY_W && y > RULER_H ? `${toneName(toneAt(y))}  ${Math.floor(tickAt(x) / bar)}:${(Math.floor(tickAt(x) / 480) % view.beats) + 1}` : ''
      if (status && !get().playing) set({ status })
      return
    }
    if (g.kind === 'move') {
      const raw = tickAt(x) - tickAt(g.x)
      const dt = Math.abs(x - g.x) < 4 ? 0 : snapTick(g.grabAt + raw, e.altKey) - g.grabAt
      const dTone = toneAt(y) - g.tone
      if (dTone !== g.lastTone) {
        g.lastTone = dTone
        beep(g.tone + dTone)
      }
      setDraft(moveNotes(g.base, g.ids, dt, dTone))
    } else if (g.kind === 'resize') {
      const end = Math.max(g.at + 15, snapTick(g.end + tickAt(x) - tickAt(g.x), e.altKey))
      if (Math.abs(x - g.x) >= 2) setDraft(resizeNote(g.base, g.id, end - g.at, view.ripple))
    } else if (g.kind === 'draw') {
      const end = snapTick(tickAt(x), e.altKey, Math.ceil)
      if (end > g.at + g.note.length || end < g.at + g.note.length - view.snap) {
        const length = Math.min(g.max, Math.max(e.altKey ? 15 : view.snap, end - g.at))
        // A plain click jitters; shrink only once the pointer really moved right of the start.
        if (tickAt(x) > g.at + view.snap / 4) g.note = { ...g.note, length }
      }
      g.note = { ...g.note, tone: Math.max(LOW, Math.min(TOP, toneAt(y))) }
      setDraft(overlay(g.base, [{ at: g.at, note: g.note }]))
    } else if (g.kind === 'point') {
      const dy = -((y - g.y) / rowH) * 10
      const pitch = movePoint(g.pitch, g.point, (x - g.x) * g.msPerPx, dy, g.free)
      setDraft(g.base.map((n) => (n.id === g.id ? { ...n, pitch } : n)))
    } else if (g.kind === 'bend') {
      // A click only selects; the curve changes once the pointer has moved.
      if (!g.drawn && Math.hypot(x - g.x, y - g.y) < 3) return
      const p = pitchAt(x, y)
      if (!p) return
      g.drawn = true
      // Shift pulls one straight line from the start instead of drawing freely.
      g.notes = e.shiftKey ? drawBend(g.base, laid.tl, g.from, p, 200) : drawBend(g.notes, laid.tl, g.last, p, 200)
      g.last = p
      setDraft(g.notes)
    } else if (g.kind === 'track') {
      const offset = Math.round(g.offset + (x - g.x) * g.msPerPx)
      updateTrack({ offset })
      set({ status: tr`伴奏從 ${offset} ms 開始` })
    } else if (g.kind === 'pan') {
      scroller.current!.scrollLeft = g.left - (x - g.x)
      scroller.current!.scrollTop = g.top - (y - g.y)
    } else if (g.kind === 'range') {
      const [a, b] = [g.from, tickAt(x)].sort((p, q) => p - q)
      select(placed.filter((p) => p.at < b && p.at + p.note.length > a).map((p) => p.note.id))
    } else {
      g.x1 = x
      g.y1 = y
      const [ta, tb] = [tickAt(Math.min(g.x0, x)), tickAt(Math.max(g.x0, x))]
      const [hi, lo] = [toneAt(Math.min(g.y0, y)), toneAt(Math.max(g.y0, y))]
      const inside = placed.filter((p) => p.at < tb && p.at + p.note.length > ta && p.note.tone <= hi && p.note.tone >= lo && (view.showRests || !isRest(p.note)))
      select([...g.keep, ...inside.map((p) => p.note.id)])
    }
  }

  const onUp = (e: React.PointerEvent) => {
    if (fingerUp(e)) return
    const g = gesture.current
    gesture.current = undefined
    if (draft) commitNotes(draft)
    setDraft(undefined)
    if (g?.kind === 'marquee') draw()
  }

  const onDouble = (e: { clientX: number; clientY: number }) => {
    const { x, y } = at(e)
    if (x < KEY_W || y < RULER_H) return
    if (track && y > size.h - STRIP) return void showTrack()
    if (tool === 'pitch') {
      if (!project.mode2) return
      const { tickAt, yOf } = geom()
      const tick = tickAt(x)
      const i = placed.findIndex((p) => tick >= p.at && tick < p.at + p.note.length)
      const n = notes[i]
      if (!n || isRest(n) || hitPoint(x, y)) return
      const ms = ((tick - placed[i].at) / 480) * (60000 / laid.tl[i].tempo)
      const height = ((yOf(n.tone) + rowH / 2 - y) / rowH) * 10
      return editNotes(new Set([n.id]), (m) => ({ ...m, pitch: m.pitch ? addPoint(m.pitch, Math.round(ms), Math.round(height)) : defaults().pitch }))
    }
    const hit = hitNote(x, y)
    if (hit) setEditing(hit.note.id)
  }

  const openMenu = (e: { clientX: number; clientY: number }) => {
    const { x, y } = at(e)
    if (x < KEY_W || y < RULER_H) return
    if (track && y > size.h - STRIP) return popup(e.clientX, e.clientY, trackMenu())
    const pt = hitPoint(x, y)
    if (pt) {
      const n = notes[pt.i]
      const edit = (fn: (p: Mode2Pitch) => Mode2Pitch | undefined) => editNotes(new Set([n.id]), (m) => {
        const { pitch, ...rest } = m
        const next = pitch && fn(pitch)
        return next ? { ...rest, pitch: next } : rest
      })
      const seg = Math.min(pt.point, n.pitch!.segs.length - 1)
      const shape = (m: PitchShape, label: string) => ({
        label, radio: true, checked: n.pitch!.segs[seg].m === m,
        run: () => edit((p) => ({ ...p, segs: p.segs.map((s, k) => (k === seg ? { ...s, m } : s)) })),
      })
      return popup(e.clientX, e.clientY, [
        shape('', tr`S 曲線 (~)`), shape('s', tr`直線 (/)`), shape('r', tr`R 曲線`), shape('j', tr`J 曲線`), '-',
        { label: tr`刪除此控制點`, run: () => edit((p) => removePoint(p, pt.point)) },
      ])
    }
    const hit = hitNote(x, y)
    if (hit && !selection.has(hit.note.id)) select([hit.note.id])
    if (hit && tool === 'pitch' && !project.mode2) {
      const ids = get().selection
      const none = !notes.some((n) => ids.has(n.id) && n.pitchBend)
      return popup(e.clientX, e.clientY, [
        { label: tr`平滑音高曲線`, disabled: none, run: () => editNotes(ids, smoothBend) },
        { label: tr`清除音高曲線`, disabled: none, run: () => editNotes(ids, clearBend) },
        '-',
        ...noteMenu(),
      ])
    }
    const tick = hit && snapTick(geom().tickAt(x) - hit.at, false)
    popup(e.clientX, e.clientY, noteMenu(hit && tick ? () => commitNotes(splitNote(get().project.notes, hit.note.id, tick)) : undefined))
  }

  const ed = editing === undefined ? undefined : placed.find((p) => p.note.id === editing)
  const finishEdit = (text: string, step: number) => {
    if (!ed) return
    if (text !== ed.note.lyric) editNotes(new Set([ed.note.id]), (n) => ({ ...n, lyric: text || 'R' }))
    let i = placed.indexOf(ed) + step
    while (step && placed[i] && isRest(placed[i].note)) i += step
    const next = step ? placed[i]?.note : undefined
    setEditing(next?.id)
    if (next) {
      select([next.id])
      window.dispatchEvent(new CustomEvent('roll:reveal', { detail: { id: next.id, edit: true } }))
    }
  }

  // The bars' own scroll events come late; without this they would pull the score back to where it was.
  const synced = useRef({ x: 0, y: 0 })
  const syncBars = () => {
    const el = scroller.current!
    if (hbar.current) hbar.current.scrollLeft = el.scrollLeft
    if (vbar.current) vbar.current.scrollTop = el.scrollTop
    synced.current = { x: hbar.current?.scrollLeft ?? 0, y: vbar.current?.scrollTop ?? 0 }
  }
  useEffect(syncBars, [contentW, contentH, size])
  const setRow = (d: number) => {
    const next = ROW_HEIGHTS[ROW_HEIGHTS.indexOf(rowH) + d]
    const el = scroller.current!
    if (!next) return
    const middle = (el.scrollTop + (size.h - RULER_H) / 2) / rowH
    setView({ rowH: next })
    requestAnimationFrame(() => (el.scrollTop = middle * next - (size.h - RULER_H) / 2))
  }

  return (
    <div className="roll">
      <div className="roll-scroll" ref={scroller} onScroll={() => { if (editing !== undefined && !ed) setEditing(undefined); syncBars(); draw() }}>
        <div style={{ width: contentW, height: contentH, position: 'relative' }}>
          <canvas
            ref={canvas} style={{ width: size.w, height: size.h }}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
            onPointerCancel={(e) => { fingers.current.delete(e.pointerId); if (!fingers.current.size) pinch.current = undefined; cancel() }}
            onPointerLeave={() => { hover.current = undefined; draw() }}
            onDoubleClick={(e) => !byFinger.current && onDouble(e)} onContextMenu={(e) => { e.preventDefault(); if (!byFinger.current) openMenu(e) }}
          />
          {ed && (
            <input
              ref={dropCaret} key={ed.note.id} className="lyric-edit" type="text" defaultValue={ed.note.lyric} autoFocus onFocus={(e) => e.target.select()}
              style={{ left: KEY_W + (ed.at * zoom) / 480, top: RULER_H + (TOP - ed.note.tone) * rowH - 2, width: Math.max(56, (ed.note.length * zoom) / 480), height: rowH + 3 }}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') finishEdit(e.currentTarget.value, 0)
                if (e.key === 'Tab') {
                  e.preventDefault()
                  finishEdit(e.currentTarget.value, e.shiftKey ? -1 : 1)
                }
                if (e.key === 'Escape') setEditing(undefined)
              }}
              onBlur={(e) => finishEdit(e.currentTarget.value, 0)}
            />
          )}
        </div>
      </div>
      <div className="roll-v">
        <div className="bar" ref={vbar} onScroll={(e) => { if (e.currentTarget.scrollTop !== synced.current.y) scroller.current!.scrollTop = e.currentTarget.scrollTop }}>
          <div style={{ width: 1, height: `calc(100% + ${Math.max(0, contentH - size.h)}px)` }} />
        </div>
        <button title={tr`降低列高`} onClick={() => setRow(-1)}>−</button>
        <button title={tr`增加列高`} onClick={() => setRow(1)}>+</button>
      </div>
      <div className="roll-h">
        <div className="pads" style={{ width: KEY_W }}>
          <button className={view.showParams ? 'on' : ''} title={tr`顯示音符參數`} aria-pressed={view.showParams} onClick={() => setView({ showParams: !view.showParams })}>P</button>
          <button className={view.showPitch ? 'on' : ''} title={tr`顯示音高線`} aria-pressed={view.showPitch} onClick={() => setView({ showPitch: !view.showPitch })}>~</button>
        </div>
        <div className="bar" ref={hbar} onScroll={(e) => { if (e.currentTarget.scrollLeft !== synced.current.x) scroller.current!.scrollLeft = e.currentTarget.scrollLeft }}>
          <div style={{ height: 1, width: `calc(100% + ${Math.max(0, contentW - size.w)}px)` }} />
        </div>
        <button title={tr`縮小`} onClick={() => setView({ zoom: Math.max(16, zoom / 1.5) })}>−</button>
        <button title={tr`放大`} onClick={() => setView({ zoom: Math.min(480, zoom * 1.5) })}>+</button>
      </div>
    </div>
  )
}

