import type { Phone } from './timing'
import { SAMPLE_RATE, type Note } from './types'

/** A rendered note, as the resampler returned it. */
export interface Part { phone: Phone; samples: Float32Array }

const at = (ms: number) => Math.round((ms * SAMPLE_RATE) / 1000)
const hz = (tone: number) => 440 * 2 ** ((tone - 69) / 12)

/** Below this the two sounds are not alike enough, e.g. in a consonant, for their phase to matter. */
const ALIKE = 0.3
/** A gain in correlation smaller than this is not worth another render. */
const GAIN = 0.02

/** How alike the two notes are over their overlap, from -1 (they cancel) to 1, with `b` moved by `shift` samples. */
function alike(a: Part, b: Part, shift: number, moved = 0): number {
  const [p, q] = [a.phone, b.phone]
  const n = at(q.ovl)
  const i0 = at(q.start - q.pre - (p.start - p.pre) + p.stp) + moved
  const j0 = at(q.stp) + shift
  let [ab, aa, bb] = [0, 0, 0]
  for (let k = 0; k < n; k++) {
    const x = a.samples[i0 + k] ?? 0
    const y = b.samples[j0 + k] ?? 0
    ab += x * y
    aa += x * x
    bb += y * y
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0
}

const joins = (a: Part | undefined, b: Part | undefined): b is Part => !!a && !!b && a.phone.index === b.phone.index - 1 && b.phone.ovl >= 1

export const phaseMatch = (a: Part, b: Part) => (joins(a, b) ? alike(a, b, 0) : undefined)

/**
 * The OPT button: cuts up to one pitch period more, or less, off the head of a note, so that where it overlaps
 * the note before the two waves run in step instead of cancelling. Returns the new STP of the notes that gain.
 */
export function alignPhases(parts: (Part | undefined)[], wanted: (n: Note) => boolean): Map<number, number> {
  const out = new Map<number, number>()
  let moved = 0
  parts.forEach((b, i) => {
    const a = parts[i - 1]
    const before = moved
    moved = 0
    if (!a || !joins(a, b) || !wanted(b.phone.note)) return
    const { note } = b.phone
    const period = Math.round(SAMPLE_RATE / hz(note.tone))
    // Centred on the present value, so that repeated use does not eat into the consonant.
    const lo = Math.max(-Math.floor(period / 2), -at(note.stp ?? 0))
    const now = alike(a, b, 0, before)
    let [best, shift] = [now, 0]
    for (let s = lo; s < lo + period; s++) {
      const r = alike(a, b, s, before)
      if (r > best) [best, shift] = [r, s]
    }
    if (best < ALIKE || best - now < GAIN) return
    moved = shift
    out.set(note.id, Math.max(0, Math.round(((note.stp ?? 0) + (shift * 1000) / SAMPLE_RATE) * 1000) / 1000))
  })
  return out
}
