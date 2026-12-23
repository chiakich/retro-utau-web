import { create } from 'zustand'

export interface Options {
  /** Notes rendered at the same time. */
  workers: number
  cacheMB: number
  /** Show the cmd window while rendering. */
  console: boolean
  /** Lyric of a new note. */
  lyric: string
  /** Percent. */
  voiceGain: number
  /** Name of the MIDI input to listen to; '' for all. */
  midiIn: string
}

const KEY = 'retro-utau.options'
const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4
export const MAX_WORKERS = Math.min(16, cores)
export const FACTORY_OPTIONS: Options = { workers: Math.max(1, Math.min(8, cores - 1)), cacheMB: 256, console: true, lyric: 'あ', voiceGain: 100, midiIn: '' }

function load(): Partial<Options> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    return {}
  }
}

export const useOptions = create<Options>(() => ({ ...FACTORY_OPTIONS, ...load() }))
export const options = useOptions.getState

export function saveOptions(o: Partial<Options>) {
  useOptions.setState(o)
  try {
    localStorage.setItem(KEY, JSON.stringify(options()))
  } catch {
    // Storage is blocked: the options last until the page closes.
  }
}
