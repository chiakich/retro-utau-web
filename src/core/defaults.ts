import { clean } from './ust'
import { DEFAULT_ENVELOPE, DEFAULT_PITCH, DEFAULT_VIBRATO, isRest, type Envelope, type Mode2Pitch, type Note, type Vibrato } from './types'

export interface NoteDefaults {
  intensity?: number
  modulation?: number
  flags?: string
  /** Unset for UTAU's own envelope, which a UST need not spell out. */
  envelope?: Envelope
  pitch: Mode2Pitch
  /** New notes get the pitch curve right away. */
  autoPitch: boolean
  vibrato: Vibrato
}

export const FACTORY: NoteDefaults = { modulation: 0, pitch: DEFAULT_PITCH, autoPitch: false, vibrato: DEFAULT_VIBRATO }

export const withDefaults = (n: Note, d: NoteDefaults): Note =>
  isRest(n) ? n : clean({ ...n, intensity: d.intensity, modulation: d.modulation, flags: d.flags || undefined, envelope: d.envelope, ...(d.autoPitch && { pitch: d.pitch }) })

const KEYS = ['p1', 'p2', 'p3', 'p4', 'p5', 'v1', 'v2', 'v3', 'v4', 'v5'] as const
export const isFactoryEnvelope = (e: Envelope) => KEYS.every((k) => e[k] === DEFAULT_ENVELOPE[k])
