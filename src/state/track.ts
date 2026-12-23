import { create } from 'zustand'
import { peaksOf } from '../core/song'
import { setTrackGain } from '../engine/player'
import { kvDelete, kvGet, kvSet } from './kv'

export interface TrackSettings {
  name: string
  /** Song time in ms at which the file begins. */
  offset: number
  /** Percent. */
  gain: number
  muted: boolean
}

export interface Track extends TrackSettings {
  buffer: AudioBuffer
  peaks: Float32Array
}

const MEMO = 'retro-utau.tracks'
export const useTrack = create<{ track?: Track }>(() => ({}))
export const track = () => useTrack.getState().track

const settings = ({ name, offset, gain, muted }: TrackSettings): TrackSettings => ({ name, offset, gain, muted })

function memo(): Record<string, TrackSettings> {
  try {
    return JSON.parse(localStorage.getItem(MEMO) ?? '{}')
  } catch {
    return {}
  }
}

async function decode(bytes: ArrayBuffer, s: TrackSettings) {
  // An offline context decodes without a click, and does not hold the sound device. Decoding empties its input.
  const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.slice(0))
  useTrack.setState({ track: { ...s, buffer, peaks: peaksOf(buffer.getChannelData(0), 44100) } })
}

export async function loadTrack(file: Blob, name: string) {
  const bytes = await file.arrayBuffer()
  // The same file again keeps the place it was moved to.
  const s = memo()[name] ?? { name, offset: 0, gain: 80, muted: false }
  await decode(bytes, s)
  await Promise.all([kvSet('track.data', bytes), kvSet('track', s)]).catch(() => {})
}

export async function restoreTrack() {
  const [s, bytes] = await Promise.all([kvGet<TrackSettings>('track'), kvGet<ArrayBuffer>('track.data')])
  if (s && bytes) await decode(bytes, s)
}

let timer: ReturnType<typeof setTimeout> | undefined

export function updateTrack(patch: Partial<TrackSettings>) {
  const old = track()
  if (!old) return
  const next = { ...old, ...patch }
  useTrack.setState({ track: next })
  setTrackGain(next.muted ? 0 : next.gain)
  clearTimeout(timer)
  timer = setTimeout(() => {
    void kvSet('track', settings(next)).catch(() => {})
    const all = Object.entries({ ...memo(), [next.name]: settings(next) }).slice(-30)
    try {
      localStorage.setItem(MEMO, JSON.stringify(Object.fromEntries(all)))
    } catch {
      // Only a convenience.
    }
  }, 300)
}

export function removeTrack() {
  clearTimeout(timer)
  if (!track()) return
  useTrack.setState({ track: undefined })
  void Promise.all([kvDelete('track'), kvDelete('track.data')]).catch(() => {})
}
