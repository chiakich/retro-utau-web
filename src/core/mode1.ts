import { mode2Cents, type TimedNote } from './pitch'
import { layout, type Finder } from './timing'
import { isRest, type Note, type Project } from './types'

/** Mode1 keeps one value in cents every 5 ticks, starting `pbStart` ms from the note. */
export const bendStep = (tempo: number) => 60000 / tempo / 96

export function bendAt(note: Note, tempo: number, ms: number): number {
  const bend = note.pitchBend
  if (!bend?.length) return 0
  const k = (ms - (note.pbStart ?? 0)) / bendStep(tempo)
  const i = Math.floor(k)
  if (i < 0 || i >= bend.length) return 0
  return bend[i] + ((bend[i + 1] ?? 0) - bend[i]) * (k - i)
}

/** `ms` in song time, `cents` as MIDI tone * 100. */
export interface PitchPos { ms: number; cents: number }

const clamp = (c: number) => Math.max(-2048, Math.min(2047, Math.round(c)))

/** Draws a straight line of pitch over whatever notes it passes. */
export function drawBend(notes: Note[], tl: TimedNote[], p: PitchPos, q: PitchPos, lead = 0): Note[] {
  const [a, b] = p.ms <= q.ms ? [p, q] : [q, p]
  return notes.map((n, i) => {
    const { start, dur, tempo } = tl[i]
    // Only a note that starts a phrase can be bent before its beat; others share that time with the note before.
    const first = i === 0 || isRest(notes[i - 1])
    if (isRest(n) || b.ms < start - (first ? lead : 0) || a.ms >= start + dur) return n
    const step = bendStep(tempo)
    const bend = [...(n.pitchBend ?? [])]
    let from = bend.length ? (n.pbStart ?? 0) : 0
    const lo = Math.max(a.ms - start, first ? -lead : 0)
    const hi = Math.min(b.ms - start, dur)
    const before = Math.max(0, Math.ceil((from - lo) / step))
    bend.unshift(...Array<number>(before).fill(0))
    from -= before * step
    while (from + (bend.length - 1) * step < dur) bend.push(0)
    const k0 = Math.max(0, Math.round((lo - from) / step))
    const k1 = Math.min(bend.length - 1, Math.max(k0, Math.round((hi - from) / step)))
    for (let k = k0; k <= k1; k++) {
      const t = start + from + k * step
      const u = b.ms > a.ms ? Math.max(0, Math.min(1, (t - a.ms) / (b.ms - a.ms))) : 1
      bend[k] = clamp(a.cents + (b.cents - a.cents) * u - n.tone * 100)
    }
    return { ...n, pbStart: Math.round(from * 1000) / 1000, pitchBend: bend }
  })
}

export const clearBend = ({ pitchBend: _bend, pbStart: _start, ...n }: Note): Note => n

export function smoothBend(n: Note): Note {
  const b = n.pitchBend
  if (!b || b.length < 3) return n
  return { ...n, pitchBend: b.map((v, i) => clamp(((b[i - 1] ?? v) + v * 2 + (b[i + 1] ?? v)) / 4)) }
}

/** Writes the Mode2 curve and vibrato out as Mode1 bends that sound the same. */
export function bakeMode2(project: Project, bank: Finder | undefined, ids: Set<number>): Note[] {
  const { tl, phones } = layout(project.notes, project.tempo, bank)
  return project.notes.map((n, i) => {
    if (!ids.has(n.id) || isRest(n)) return n
    const { start, dur, tempo } = tl[i]
    const p = phones[i]
    const step = bendStep(tempo)
    const before = Math.ceil(((p ? p.pre + p.stp : 0) + 0.001) / step)
    const end = p ? Math.max(dur, p.length - p.pre) : dur
    const next = tl[i + 1]
    const last = !next || isRest(next.note) ? start + dur - 0.001 : Infinity
    const bend: number[] = []
    for (let k = -before; k * step <= end + step; k++) bend.push(clamp(mode2Cents(tl, i, Math.min(start + k * step, last)) - n.tone * 100))
    return { ...n, pbStart: Math.round(-before * step * 1000) / 1000, pitchBend: bend }
  })
}
