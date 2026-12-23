import { timeline, type TimedNote } from './pitch'
import { isRest, type Note, type Project } from './types'
import { clean } from './ust'

/** Song time to score position and back; before the first and after the last note the tempo there goes on. */
export function songMap(tl: TimedNote[], tempo: number) {
  const ticks = [0]
  for (const t of tl) ticks.push(ticks.at(-1)! + t.note.length)
  const last = tl.at(-1)
  const end = { ms: last ? last.start + last.dur : 0, tick: ticks.at(-1)!, tempo: last?.tempo ?? tempo }
  const find = (beyond: (i: number) => boolean) => {
    let [a, b] = [0, tl.length]
    while (a < b) {
      const m = (a + b) >> 1
      if (beyond(m)) a = m + 1
      else b = m
    }
    return Math.max(0, a - 1)
  }
  return {
    tickAt(ms: number) {
      if (!last || ms >= end.ms) return end.tick + ((ms - end.ms) * end.tempo * 480) / 60000
      const i = find((k) => tl[k].start <= ms)
      return ticks[i] + ((ms - tl[i].start) * tl[i].tempo * 480) / 60000
    },
    msAt(tick: number) {
      if (!last || tick >= end.tick) return end.ms + ((tick - end.tick) * 60000) / end.tempo / 480
      const i = find((k) => ticks[k] <= tick)
      return tl[i].start + ((tick - ticks[i]) * 60000) / tl[i].tempo / 480
    },
  }
}

export const PEAK_MS = 10

/** The loudest sample of every 10 ms. */
export function peaksOf(x: Float32Array, sr: number): Float32Array {
  const step = (sr * PEAK_MS) / 1000
  const out = new Float32Array(Math.ceil(x.length / step))
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i])
    const k = Math.floor(i / step)
    if (v > out[k]) out[k] = v
  }
  return out
}

/** Takes out rests; a tempo change on one moves on to the next note. */
export function dropRests(notes: Note[], ids: Set<number>): Note[] {
  const out: Note[] = []
  let tempo: number | undefined
  for (const n of notes) {
    if (isRest(n) && ids.has(n.id)) {
      tempo = n.tempo ?? tempo
      continue
    }
    out.push(tempo && !n.tempo ? { ...n, tempo } : n)
    tempo = undefined
  }
  return out
}

/** Puts another song after this one, at its own tempo. */
export function appendProject(p: Project, other: Project): Project {
  const now = timeline(p.notes, p.tempo).at(-1)?.tempo ?? p.tempo
  const added = other.notes.map((n, i) => clean({
    ...n,
    tempo: i === 0 && !n.tempo && other.tempo !== now ? other.tempo : n.tempo,
    // The other song's flags have nowhere else to go; with flags on this song they would clash.
    flags: isRest(n) || p.flags ? n.flags : (n.flags ?? '') + other.flags || undefined,
  }))
  return { ...p, notes: [...p.notes, ...added] }
}

/** A song of its own, from the first to the last selected note. */
export function excerpt(p: Project, ids: Set<number>): Project {
  const a = p.notes.findIndex((n) => ids.has(n.id))
  const b = p.notes.findLastIndex((n) => ids.has(n.id))
  if (a < 0) return { ...p, notes: [] }
  const { tempo } = timeline(p.notes, p.tempo)[a]
  const [{ tempo: _, ...first }, ...others] = p.notes.slice(a, b + 1)
  return { ...p, tempo, notes: [first, ...others] }
}
