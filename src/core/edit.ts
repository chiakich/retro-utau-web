import { isRest, newId, type Note } from './types'
import { clean } from './ust'

export interface Placed {
  note: Note
  at: number
}

export const rest = (length: number, tone = 60): Note => ({ id: newId(), length, lyric: 'R', tone })

export function place(notes: Note[]): Placed[] {
  let at = 0
  return notes.map((note) => {
    const p = { note, at }
    at += note.length
    return p
  })
}

export const totalTicks = (notes: Note[]) => notes.reduce((s, n) => s + n.length, 0)

/** Rebuilds the gapless UST list; rests of `old` that still start inside a gap are reused. */
export function assemble(sung: Placed[], old: Placed[]): Note[] {
  const list = [...sung].sort((a, b) => a.at - b.at)
  const rests = old.filter((p) => isRest(p.note))
  const out: Note[] = []
  const starts: number[] = []
  const used = new Set<number>()
  let at = 0
  const push = (n: Note) => {
    out.push(n)
    starts.push(at)
    at += n.length
  }
  for (const p of list) {
    if (p.at > at) {
      const reuse = rests.find((r) => r.at >= at && r.at < p.at && !used.has(r.note.id))
      if (reuse) used.add(reuse.note.id)
      push(reuse ? { ...reuse.note, length: p.at - at } : rest(p.at - at))
    }
    push(p.note)
  }
  // A tempo change on a rest that went away moves to the next item.
  for (const r of rests) {
    if (used.has(r.note.id) || !r.note.tempo) continue
    const i = starts.findIndex((s) => s >= r.at)
    if (i >= 0 && !out[i].tempo) out[i] = { ...out[i], tempo: r.note.tempo }
  }
  return out
}

/** Puts `top` over the other notes: what it covers is trimmed or removed. */
export function overlay(notes: Note[], top: Placed[], drop: Set<number> = new Set()): Note[] {
  const old = place(notes)
  const ids = new Set(top.map((p) => p.note.id))
  let under = old.filter((p) => !isRest(p.note) && !ids.has(p.note.id) && !drop.has(p.note.id))
  for (const t of top) {
    const s = t.at
    const e = t.at + t.note.length
    under = under.flatMap((u) => {
      const us = u.at
      const ue = u.at + u.note.length
      if (ue <= s || us >= e) return [u]
      if (us < s) return [{ at: us, note: { ...u.note, length: s - us } }]
      if (ue > e) return [{ at: e, note: { ...u.note, length: ue - e } }]
      return []
    })
  }
  return assemble([...under, ...top], old)
}

export function moveNotes(notes: Note[], ids: Set<number>, dTicks: number, dTone: number): Note[] {
  const sel = place(notes).filter((p) => ids.has(p.note.id))
  if (!sel.length) return notes
  const sung = sel.filter((p) => !isRest(p.note))
  const clampTone = (t: number) => Math.max(24, Math.min(107, t))
  if (dTicks === 0 || !sung.length) return notes.map((n) => (ids.has(n.id) ? { ...n, tone: clampTone(n.tone + dTone) } : n))
  const dt = Math.max(dTicks, -sung[0].at)
  return overlay(notes, sung.map((p) => ({ at: p.at + dt, note: { ...p.note, tone: clampTone(p.note.tone + dTone) } })))
}

export function resizeNote(notes: Note[], id: number, length: number, ripple: boolean): Note[] {
  const len = Math.max(15, Math.round(length))
  const p = place(notes).find((x) => x.note.id === id)
  if (!p) return notes
  if (ripple || isRest(p.note)) return notes.map((n) => (n.id === id ? { ...n, length: len } : n))
  return overlay(notes, [{ at: p.at, note: { ...p.note, length: len } }])
}

export function deleteNotes(notes: Note[], ids: Set<number>, mode: 'close' | 'rest'): Note[] {
  if (mode === 'close') return notes.filter((n) => !ids.has(n.id))
  const out: Note[] = []
  for (const n of notes) {
    const last = out.at(-1)
    if (!ids.has(n.id)) out.push(n)
    else if (last && isRest(last) && !n.tempo) out[out.length - 1] = { ...last, length: last.length + n.length }
    else out.push(clean({ ...rest(n.length, n.tone), tempo: n.tempo }))
  }
  while (out.length && isRest(out.at(-1)!) && ids.has(notes.at(-1)!.id)) out.pop()
  return out
}

/** Copies with fresh ids. */
export const cloneNotes = (list: Note[]) => list.map((n) => ({ ...structuredClone(n), id: newId() }))

export function insertAt(notes: Note[], index: number, list: Note[]): Note[] {
  return [...notes.slice(0, index), ...list, ...notes.slice(index)]
}

export function splitNote(notes: Note[], id: number, tick: number): Note[] {
  return notes.flatMap((n) => {
    if (n.id !== id || tick <= 0 || tick >= n.length) return [n]
    const { tempo: _tempo, pitch: _pitch, vibrato, ...tail } = structuredClone(n)
    const head = { ...n, length: tick }
    delete head.vibrato
    return [head, clean({ ...tail, vibrato, id: newId(), length: n.length - tick })]
  })
}

/** Joins the first to the last selected note into one. */
export function joinNotes(notes: Note[], ids: Set<number>): Note[] {
  const idx = notes.flatMap((n, i) => (ids.has(n.id) ? [i] : []))
  if (idx.length < 2) return notes
  const [a, b] = [idx[0], idx.at(-1)!]
  const span = notes.slice(a, b + 1)
  return [...notes.slice(0, a), { ...span[0], length: totalTicks(span) }, ...notes.slice(b + 1)]
}

export function quantize(notes: Note[], ids: Set<number>, grid: number): Note[] {
  const old = place(notes)
  const snap = (t: number) => Math.round(t / grid) * grid
  const sung = old.filter((p) => !isRest(p.note)).map((p) => {
    if (!ids.has(p.note.id)) return p
    const at = snap(p.at)
    return { at, note: { ...p.note, length: Math.max(grid, snap(p.at + p.note.length) - at) } }
  })
  const fixed: Placed[] = []
  for (const p of sung) {
    const prev = fixed.at(-1)
    const at = prev ? Math.max(p.at, prev.at + grid) : p.at
    if (prev && prev.at + prev.note.length > at) prev.note = { ...prev.note, length: at - prev.at }
    fixed.push({ at, note: p.note })
  }
  return assemble(fixed, old)
}
