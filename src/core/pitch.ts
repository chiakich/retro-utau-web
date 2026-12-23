import { isRest, type Mode2Pitch, type Note, type PitchShape, type Vibrato } from './types'

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export const toneName = (t: number) => NAMES[((t % 12) + 12) % 12] + (Math.floor(t / 12) - 1)
export const isBlackKey = (t: number) => NAMES[((t % 12) + 12) % 12].length > 1

export function parseToneName(s: string): number | undefined {
  const m = /^\s*([A-Ga-g])([#b♯♭]?)(-?\d+)\s*$/.exec(s)
  if (!m) return undefined
  const base = [9, 11, 0, 2, 4, 5, 7][m[1].toUpperCase().charCodeAt(0) - 65]
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0
  return (Number(m[3]) + 1) * 12 + base + acc
}

export function shapeAt(m: PitchShape, u: number): number {
  if (m === 's') return u
  if (m === 'r') return Math.sin((Math.PI / 2) * u)
  if (m === 'j') return 1 - Math.cos((Math.PI / 2) * u)
  return (1 - Math.cos(Math.PI * u)) / 2
}

/** Height in 10-cent units at `t` ms from the note start; `y0` is the height of the first point. */
export function mode2At(p: Mode2Pitch, y0: number, t: number): number {
  let x = p.x
  let y = y0
  if (t <= x) return y
  for (const s of p.segs) {
    if (t < x + s.w) return y + (s.y - y) * shapeAt(s.m, (t - x) / s.w)
    x += s.w
    y = s.y
  }
  return y
}

/** Vibrato in cents at `t` ms from the note start. */
export function vibratoAt(v: Vibrato, dur: number, t: number): number {
  const len = (dur * Math.min(v.length, 100)) / 100
  const u = t - (dur - len)
  if (u < 0 || u > len || len <= 0 || v.cycle <= 0) return 0
  const fi = (len * v.fadeIn) / 100
  const fo = (len * v.fadeOut) / 100
  const fade = Math.min(1, fi > 0 ? u / fi : 1, fo > 0 ? (len - u) / fo : 1)
  return v.depth * fade * (Math.sin(2 * Math.PI * (u / v.cycle + v.phase / 100)) + v.height / 100)
}

export interface TimedNote {
  note: Note
  start: number
  dur: number
  tempo: number
}

/** Start and length in ms; a note's tempo holds until the next change. */
export function timeline(notes: Note[], tempo: number): TimedNote[] {
  let at = 0
  let bpm = tempo
  return notes.map((note) => {
    if (note.tempo && note.tempo > 0) bpm = note.tempo
    const dur = (note.length / 480) * (60000 / bpm)
    const t = { note, start: at, dur, tempo: bpm }
    at += dur
    return t
  })
}

/** Height of a note's first pitch point: a note that follows another starts from that note's tone. */
export function firstPointY(notes: { note: Note }[], i: number): number {
  const n = notes[i].note
  const prev = notes[i - 1]?.note
  return prev && !isRest(prev) ? (prev.tone - n.tone) * 10 : (n.pitch?.y ?? 0)
}

/** Absolute pitch of the melody line in cents (MIDI * 100) at `ms`, seen from note `i`. */
export function mode2Cents(tl: TimedNote[], i: number, ms: number): number {
  let k = i
  while (k > 0 && ms < tl[k].start) k--
  while (k < tl.length - 1 && ms >= tl[k].start + tl[k].dur) k++
  // A rest already belongs to the note after it.
  let owner = k
  while (owner < tl.length - 1 && isRest(tl[owner].note)) owner++
  if (isRest(tl[owner].note)) owner = i
  let cents = tl[owner].note.tone * 100
  for (let j = Math.max(0, owner - 2); j <= Math.min(tl.length - 1, owner + 2); j++) {
    const { note, start, dur } = tl[j]
    if (isRest(note)) continue
    const t = ms - start
    if (note.pitch) {
      const y0 = firstPointY(tl, j)
      const y = mode2At(note.pitch, y0, t)
      if (t >= 0) cents += y * 10
      else if (j > 0 && ms >= tl[j - 1].start) cents += (isRest(tl[j - 1].note) ? y : y - y0) * 10
    }
    if (note.vibrato && t >= 0 && t <= dur) cents += vibratoAt(note.vibrato, dur, t)
  }
  return cents
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** UTAU pitch string: 12-bit two's complement cents, `#n#` repeats the last value n more times. */
export function encodePitchBend(cents: number[]): string {
  let out = ''
  for (let i = 0; i < cents.length; ) {
    const v = Math.max(-2048, Math.min(2047, Math.round(cents[i])))
    let run = 1
    while (i + run < cents.length && Math.max(-2048, Math.min(2047, Math.round(cents[i + run]))) === v) run++
    const u = v < 0 ? v + 4096 : v
    const pair = B64[u >> 6] + B64[u & 63]
    out += run > 3 ? `${pair}#${run - 1}#` : pair.repeat(run)
    i += run
  }
  return out
}
