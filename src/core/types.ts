export type PitchShape = '' | 's' | 'r' | 'j'

export interface PitchSegment {
  /** Width in ms. */
  w: number
  /** End height in 10-cent units; the last segment always lands on 0. */
  y: number
  m: PitchShape
}

export interface Mode2Pitch {
  /** Start in ms relative to the note. */
  x: number
  y: number
  segs: PitchSegment[]
}

export interface Vibrato {
  length: number
  cycle: number
  depth: number
  fadeIn: number
  fadeOut: number
  phase: number
  height: number
}

/** UTAU order: p1 p2 p3 v1 v2 v3 v4 % p4 p5 v5. */
export interface Envelope {
  p1: number
  p2: number
  p3: number
  p4: number
  p5?: number
  v1: number
  v2: number
  v3: number
  v4: number
  v5?: number
}

export interface Note {
  id: number
  length: number
  lyric: string
  tone: number
  tempo?: number
  preutter?: number
  overlap?: number
  stp?: number
  velocity?: number
  intensity?: number
  modulation?: number
  flags?: string
  envelope?: Envelope
  pitch?: Mode2Pitch
  vibrato?: Vibrato
  label?: string
  pbStart?: number
  pitchBend?: number[]
  /** Entries this editor does not know, kept for a lossless round trip. */
  extra?: [string, string][]
}

export interface Project {
  name: string
  tempo: number
  flags: string
  mode2: boolean
  voiceDir: string
  outFile: string
  notes: Note[]
  extra?: [string, string][]
}

export interface Oto {
  /** Folder inside the voicebank, '' for the root. */
  dir: string
  file: string
  alias: string
  offset: number
  consonant: number
  cutoff: number
  preutter: number
  overlap: number
}

export const TICKS_PER_BEAT = 480
export const SAMPLE_RATE = 44100

export const DEFAULT_ENVELOPE: Envelope = { p1: 0, p2: 5, p3: 35, p4: 0, v1: 0, v2: 100, v3: 100, v4: 0 }
export const DEFAULT_PITCH: Mode2Pitch = { x: -40, y: 0, segs: [{ w: 80, y: 0, m: '' }] }
export const DEFAULT_VIBRATO: Vibrato = { length: 65, cycle: 180, depth: 35, fadeIn: 20, fadeOut: 20, phase: 0, height: 0 }

export const isRest = (n: Pick<Note, 'lyric'>) => /^(r|R|)$/.test(n.lyric.trim())

let nextId = 1
export const newId = () => nextId++
