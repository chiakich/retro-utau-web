import { timeline, type TimedNote } from './pitch'
import { DEFAULT_ENVELOPE, isRest, type Envelope, type Note, type Oto } from './types'
import type { Voicebank } from './voicebank'

export interface Phone extends TimedNote {
  index: number
  oto: Oto
  velocity: number
  /** After velocity scaling and the fit to the previous note, in ms. */
  pre: number
  ovl: number
  stp: number
  /** Audible length, from `start - pre`. */
  length: number
  envelope: Envelope
}

export type Finder = Pick<Voicebank, 'find'>

export const velocityRatio = (v: number) => 2 ** (1 - v / 100)

/** Phones by note index; rests and lyrics without a sample are left out. */
export function layout(notes: Note[], tempo: number, bank: Finder | undefined): { tl: TimedNote[]; phones: (Phone | undefined)[] } {
  const tl = timeline(notes, tempo)
  const phones = tl.map((t, index): Phone | undefined => {
    const { note } = t
    if (isRest(note)) return undefined
    const oto = bank?.find(note.lyric, note.tone)
    if (!oto) return undefined
    const velocity = note.velocity ?? 100
    const ratio = velocityRatio(velocity)
    let pre = (note.preutter ?? oto.preutter) * ratio
    let ovl = (note.overlap ?? oto.overlap) * ratio
    let stp = note.stp ?? 0
    const prev = tl[index - 1]
    if (prev) {
      const room = isRest(prev.note) ? prev.dur : prev.dur / 2
      if (pre - ovl > room) {
        const k = room / (pre - ovl)
        stp += pre * (1 - k)
        pre *= k
        ovl *= k
      }
    }
    return { ...t, index, oto, velocity, pre, ovl, stp, length: 0, envelope: note.envelope ?? DEFAULT_ENVELOPE }
  })
  phones.forEach((p, i) => {
    if (!p) return
    const next = phones[i + 1]
    p.length = Math.max(0, p.dur + p.pre - (next ? next.pre - next.ovl : 0))
  })
  return { tl, phones }
}

/** Envelope corners as [ms, percent], in order, for a phone `length` ms long. */
export function envelopePoints(e: Envelope, length: number): [number, number][] {
  const pts: [number, number][] = [[e.p1, e.v1], [e.p1 + e.p2, e.v2]]
  if (e.p5 !== undefined) pts.push([e.p1 + e.p2 + e.p5, e.v5 ?? 100])
  pts.push([length - e.p4 - e.p3, e.v3], [length - e.p4, e.v4])
  let last = 0
  return pts.map(([x, y]) => [(last = Math.min(length, Math.max(last, x))), y])
}

export function envelopeAt(points: [number, number][], ms: number): number {
  if (ms < points[0][0] || ms > points[points.length - 1][0]) return 0
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    if (ms <= x1) return (x1 > x0 ? y0 + ((y1 - y0) * (ms - x0)) / (x1 - x0) : y1) / 100
  }
  return 0
}

/** The P2P3 / P1P4 buttons: fades sized to the overlaps, so neighbours cross-fade. */
export function crossfade(phones: (Phone | undefined)[], i: number, mode: 'p2p3' | 'p1p4'): Envelope | undefined {
  const p = phones[i]
  if (!p) return undefined
  const next = phones[i + 1]
  const e = p.envelope
  const head = phones[i - 1] && p.ovl > 0 ? p.ovl : 5
  const tail = next && next.ovl > 0 ? next.ovl : 35
  const r = (v: number) => Math.round(v * 10) / 10
  return mode === 'p2p3'
    ? { ...e, p1: 0, p2: r(head), p3: r(tail), p4: 0, v1: 0, v4: 0 }
    : { ...e, p1: r(head), p2: 5, p3: 35, p4: r(tail), v1: 0, v4: 0 }
}

/** The ACPT button: writes the automatically fitted timing into the note, so it can be edited from there. */
export function acceptFit(n: Note, p: Phone | undefined): Note {
  if (!p) return n
  const ratio = velocityRatio(p.velocity)
  const r = (v: number) => Math.round(v * 1000) / 1000
  return { ...n, preutter: r(p.pre / ratio), overlap: r(p.ovl / ratio), stp: r(p.stp) }
}
