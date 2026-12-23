let ctx: AudioContext | undefined
let trackOut: GainNode | undefined
let current: { sources: AudioBufferSourceNode[]; startedAt: number; offsetMs: number; onEnd?: () => void } | undefined
let held = false

export function audio(): AudioContext {
  if (!ctx) {
    // Without this an iPhone's mute switch also silences Web Audio.
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'playback'
    ctx = new AudioContext({ sampleRate: 44100 })
    trackOut = ctx.createGain()
    trackOut.connect(ctx.destination)
  }
  if (ctx.state !== 'running') void ctx.resume()
  return ctx
}

/** Percent; heard at once, also while playing. */
export function setTrackGain(percent: number) {
  if (trackOut) trackOut.gain.value = percent / 100
}

export function stop() {
  const c = current
  current = undefined
  held = false
  if (!c) return
  for (const s of c.sources) {
    s.onended = null
    s.stop()
  }
  c.onEnd?.()
}

/** Freezes or resumes the song; returns whether it is now paused. */
export function pause(): boolean {
  if (!current || !ctx) return false
  held = !held
  void (held ? ctx.suspend() : ctx.resume())
  return held
}

export interface PlayOptions {
  /** Song time to start at, when that is before the first sample. */
  from?: number
  /** Percent. */
  gain?: number
  track?: { buffer: AudioBuffer; offset: number; gain: number }
  /** Goes on until the backing track is over too. */
  tail?: boolean
}

export function play(samples: Float32Array<ArrayBuffer>, offsetMs = 0, onEnd?: () => void, { from = offsetMs, gain = 100, track, tail = false }: PlayOptions = {}) {
  stop()
  const ac = audio()
  const startedAt = ac.currentTime + 0.03
  const at = (ms: number) => startedAt + (ms - from) / 1000
  const sources: { src: AudioBufferSourceNode; end: number }[] = []
  const voiceEnd = offsetMs + samples.length / 44.1
  if (samples.length) {
    const buf = ac.createBuffer(1, samples.length, 44100)
    buf.copyToChannel(samples, 0)
    const src = ac.createBufferSource()
    src.buffer = buf
    const g = ac.createGain()
    g.gain.value = gain / 100
    src.connect(g).connect(ac.destination)
    src.start(at(offsetMs))
    sources.push({ src, end: voiceEnd })
  }
  const trackEnd = track ? track.offset + track.buffer.duration * 1000 : -Infinity
  if (track && trackEnd > from && (tail || track.offset < voiceEnd)) {
    const src = ac.createBufferSource()
    src.buffer = track.buffer
    src.connect(trackOut!)
    setTrackGain(track.gain)
    src.start(at(Math.max(from, track.offset)), Math.max(0, from - track.offset) / 1000)
    if (!tail) src.stop(at(voiceEnd))
    sources.push({ src, end: tail ? trackEnd : Math.min(trackEnd, voiceEnd - 1) })
  }
  if (!sources.length) return onEnd?.()
  current = { sources: sources.map((s) => s.src), startedAt, offsetMs: from, onEnd }
  sources.reduce((a, b) => (b.end > a.end ? b : a)).src.onended = stop
}

// MTC reports every two frames; the clock runs on in between and stops soon after the last report.
const CLOCK_HOLD_MS = 250
let clock: { ms: number; at: number } | undefined
export const setClock = (ms: number) => { clock = { ms, at: performance.now() } }

/** Song position in ms, of our own playback or an MTC master; undefined when neither runs. */
export function position(): number | undefined {
  if (current && ctx) return current.offsetMs + Math.max(0, ctx.currentTime - current.startedAt) * 1000
  const age = clock ? performance.now() - clock.at : Infinity
  return age < CLOCK_HOLD_MS ? clock!.ms + age : undefined
}

export function beep(tone: number) {
  // audio() would also wake a paused song.
  if (held) return
  const ac = audio()
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = 'triangle'
  osc.frequency.value = 440 * 2 ** ((tone - 69) / 12)
  g.gain.setValueAtTime(0.2, ac.currentTime)
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.35)
  osc.connect(g).connect(ac.destination)
  osc.start()
  osc.stop(ac.currentTime + 0.36)
}
