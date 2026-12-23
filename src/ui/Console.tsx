import { memo, useLayoutEffect, useRef } from 'react'
import { create } from 'zustand'
import { closingLines, outputSamples, plain, progressLine, resamplerLog, resamplerOutput, wavtoolOutput, type ConsoleLine } from '../core/batlog'
import type { ResampleJob } from '../core/render'
import { layout } from '../core/timing'
import type { Project } from '../core/types'
import type { Voicebank } from '../core/voicebank'
import type { NoteInfo } from '../engine/session'
import { closeWin, openWin } from '../state/store'
import { OnUnmount } from './widgets'

// The default screen buffer of cmd.exe.
const BUFFER = 300
// 100 x 25 characters of 8.2 x 16, plus the frame; the file names need more than 80 columns.
const COLUMNS_W = 854
const ROWS_H = 432

// How far the text may lag behind the render, and how long it may go on after it. Beyond that it scrolls faster.
const LAG_MS = 500
// Lines that fill the window, and how long it stays hidden at most while waiting for them.
const SCREEN = 27
const HIDDEN_MS = 1500

const useConsole = create<{ lines: (ConsoleLine & { id: number })[] }>(() => ({ lines: [] }))

/** Notes finish in bursts; their blocks wait here and go out one after the other. */
let queue: ConsoleLine[] = []
let at = 0
let raf = 0
let nextId = 0
let last = 0
let owed = 0
let shown = 0
let reveal: (() => void) | undefined
let revealedAt = 0
let finish: { resolve: () => void; by: number } | undefined

function pump(now: number) {
  const waiting = queue.slice(at).reduce((ms, l) => ms + l.ms, 0)
  const room = finish ? Math.max(1, finish.by - now) : LAG_MS
  owed += Math.min(100, now - last) * Math.max(1, waiting / room)
  last = now
  const lines = [...useConsole.getState().lines]
  let more = true
  let printed = false
  while (owed > 0) {
    const l = queue[at++]
    if (!l) {
      queue = []
      at = 0
      more = false
      break
    }
    if (lines.at(-1)?.over) lines.pop()
    lines.push({ ...l, id: nextId++ })
    if (!l.over) shown++
    if (shown > SCREEN) owed -= l.ms
    printed = true
  }
  if (printed) useConsole.setState({ lines: lines.slice(-BUFFER) })
  if (shown >= SCREEN) reveal?.()
  if (more) raf = requestAnimationFrame(pump)
  else {
    raf = 0
    owed = 0
    if (finish) {
      reveal?.()
      // A short log would only flash by.
      setTimeout(finish.resolve, Math.max(0, revealedAt + 400 - performance.now()))
    }
  }
}

function print(lines: ConsoleLine[]) {
  queue = [...queue.slice(at), ...lines]
  at = 0
  if (raf) return
  last = performance.now()
  raf = requestAnimationFrame(pump)
}

function reset() {
  cancelAnimationFrame(raf)
  raf = owed = at = shown = 0
  queue = []
  finish = undefined
  useConsole.setState({ lines: [] })
}

/** Workers finish out of order; the log goes out in song order, as from the batch file. */
export function renderLog(project: Project, bank: Voicebank, from: number, to: number, output: string) {
  reset()
  const { phones } = layout(project.notes, project.tempo, bank)
  const ready = new Map<number, ConsoleLine[]>()
  let next = from
  const flush = () => {
    for (; next < to; next++) {
      const p = phones[next]
      const block = p && p.length > 0 ? ready.get(next) : wavtoolOutput()
      if (!block) break
      ready.delete(next)
      print(block)
    }
  }
  return {
    note(job: ResampleJob, info: NoteInfo) {
      const i = job.phone.index
      const made = info.error ? plain([`${job.phone.oto.file}: ${info.error}`])
        : info.cached ? []
          : resamplerOutput(resamplerLog(job, i, { hz: info.sourceHz, samples: info.sourceSamples }))
      ready.set(i, [
        ...plain([progressLine(i - from + 1, to - from)]), ...made,
        ...wavtoolOutput(info.error ? 0 : outputSamples(Number(job.args[4]))),
      ])
      flush()
    },
    /** Resolves when everything has scrolled past. */
    end(): Promise<void> {
      flush()
      return new Promise((resolve) => {
        finish = { resolve, by: performance.now() + LAG_MS }
        // Hidden tabs get no animation frames.
        setTimeout(resolve, LAG_MS + 1000)
        print(plain(closingLines(output)))
      })
    },
  }
}

// The terminal grid: a CJK character takes two cells, the arrow one.
const cells = (text: string) => text.split(/([\u2e80-\uffef]+|→)/).map((s, i) => (i % 2 ? <span key={i} className={s === '→' ? 'arrow' : 'wide'}>{s}</span> : s))

const Line = memo(({ text }: { text: string }) => <div>{text ? cells(text) : ' '}</div>)

function ConsoleBody() {
  const lines = useConsole((s) => s.lines)
  const ref = useRef<HTMLPreElement>(null)
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [lines])
  // After a \r the cursor sits at the start of the line it will overwrite.
  const over = lines.at(-1)?.over ? lines.at(-1) : undefined
  return (
    <pre ref={ref} className="console-text">
      {lines.map((l) => l !== over && <Line key={l.id} text={l.text} />)}
      <div><span className="caret" />{over ? cells(over.text) : ' '}</div>
    </pre>
  )
}

let closeOpen: (() => void) | undefined

/** Appears with its first screen already full, so it is scrolling from the start. Returns a function that closes it. */
export function openConsole(onClosed: () => void) {
  closeOpen?.()
  let id: ReturnType<typeof openWin> | undefined
  const show = () => {
    clearTimeout(timer)
    reveal = undefined
    revealedAt = performance.now()
    id = openWin({
      title: 'C:\\WINDOWS\\system32\\cmd.exe', icon: 'console', className: 'console', resizable: { w: Math.min(COLUMNS_W, innerWidth - 20), h: ROWS_H },
      body: <OnUnmount run={onClosed}><ConsoleBody /></OnUnmount>,
    })
  }
  const timer = setTimeout(show, HIDDEN_MS)
  reveal = show
  const close = () => {
    clearTimeout(timer)
    if (reveal === show) reveal = undefined
    if (id !== undefined) closeWin(id)
    if (closeOpen === close) closeOpen = undefined
  }
  return (closeOpen = close)
}
