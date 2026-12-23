import { bendAt } from './mode1'
import { encodePitchBend, mode2Cents, toneName } from './pitch'
import { envelopeAt, envelopePoints, layout, type Finder, type Phone } from './timing'
import { isRest, SAMPLE_RATE, type Project } from './types'

export interface ResampleJob {
  phone: Phone
  /** Resampler arguments after `in.wav out.wav`. */
  args: string[]
}

const f = (v: number) => String(Math.round(v * 1000) / 1000)

/** The resampler counts one bend point per 1/96 beat, in whole samples. */
export const bendStepMs = (tempo: number) =>
  (Math.max(1, Math.floor((60 / tempo / 96) * SAMPLE_RATE + 0.5)) / SAMPLE_RATE) * 1000

export function planJobs(project: Project, bank: Finder, from = 0, to = project.notes.length): ResampleJob[] {
  const { tl, phones } = layout(project.notes, project.tempo, bank)
  const jobs: ResampleJob[] = []
  for (let i = from; i < to; i++) {
    const p = phones[i]
    if (!p || p.length <= 0) continue
    const { note, oto } = p
    const need = Math.max(p.length + p.stp, oto.consonant)
    const len = Math.ceil(need / 50 + 0.5) * 50
    const step = bendStepMs(p.tempo)
    const t0 = p.start - p.pre - p.stp
    // Past its end into a rest, a note keeps its last pitch instead of taking the next one's.
    const next = tl[i + 1]
    const last = !next || isRest(next.note) ? p.start + p.dur - 0.001 : Infinity
    const cents: number[] = []
    for (let k = 0; k <= Math.ceil((p.length + p.stp) / step) + 1; k++) {
      const ms = t0 + k * step
      cents.push(project.mode2 ? mode2Cents(tl, i, Math.min(ms, last)) - note.tone * 100 : bendAt(note, p.tempo, ms - p.start))
    }
    jobs.push({
      phone: p,
      args: [
        toneName(note.tone), f(p.velocity), (note.flags ?? '') + project.flags, f(oto.offset), String(len), f(oto.consonant),
        f(oto.cutoff), f(note.intensity ?? 100), f(note.modulation ?? 100), `!${f(p.tempo)}`, encodePitchBend(cents),
      ],
    })
  }
  return jobs
}

export interface Rendered {
  samples: Float32Array<ArrayBuffer>
  /** Song time of the first sample. */
  startMs: number
}

/** The wavtool: envelopes each note and adds it at its place. */
export function mix(parts: { phone: Phone; samples: Float32Array }[]): Rendered {
  if (!parts.length) return { samples: new Float32Array(0), startMs: 0 }
  const startMs = Math.min(...parts.map(({ phone: p }) => p.start - p.pre))
  const endMs = Math.max(...parts.map(({ phone: p }) => p.start - p.pre + p.length))
  const at = (ms: number) => Math.round((ms * SAMPLE_RATE) / 1000)
  const out = new Float32Array(at(endMs - startMs) + 1)
  for (const { phone: p, samples } of parts) {
    const pos = at(p.start - p.pre - startMs)
    const skip = at(p.stp)
    const env = envelopePoints(p.envelope, p.length)
    const n = Math.min(at(p.length), samples.length - skip, out.length - pos)
    for (let k = Math.max(0, -skip); k < n; k++) out[pos + k] += samples[skip + k] * envelopeAt(env, (k * 1000) / SAMPLE_RATE)
  }
  return { samples: out, startMs }
}
