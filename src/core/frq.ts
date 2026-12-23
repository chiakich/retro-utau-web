/** Editing of pitch tables; a frame of 0 Hz has no pitch, and the resampler treats it as the average. */
export type Range = [from: number, to: number]

const map = (f0: Float64Array, [a, b]: Range, fn: (hz: number, i: number) => number) => f0.map((hz, i) => (i >= a && i < b ? fn(hz, i) : hz))

export function average(f0: Float64Array): number {
  const voiced = f0.filter((hz) => hz > 0)
  return voiced.length ? voiced.reduce((a, b) => a + b, 0) / voiced.length : 0
}

export const scale = (f0: Float64Array, r: Range, k: number) => map(f0, r, (hz) => hz * k)
export const unvoice = (f0: Float64Array, r: Range) => map(f0, r, () => 0)

/** Joins two points with a line that is straight in pitch, not in Hz. */
export function drawLine(f0: Float64Array, [i, hzI]: [number, number], [j, hzJ]: [number, number]): Float64Array {
  const [a, b] = i <= j ? [i, j] : [j, i]
  return map(f0, [a, b + 1], (_, k) => (i === j ? hzJ : hzI * (hzJ / hzI) ** ((k - i) / (j - i))))
}

/** Replaces a range with a line between the voiced frames around it. */
export function bridge(f0: Float64Array, [a, b]: Range): Float64Array {
  const left = f0.findLastIndex((hz, i) => i < a && hz > 0)
  const right = f0.findIndex((hz, i) => i >= b && hz > 0)
  if (left < 0 && right < 0) return f0
  const from: [number, number] = left < 0 ? [a, f0[right]] : [left, f0[left]]
  const to: [number, number] = right < 0 ? [b - 1, f0[left]] : [right, f0[right]]
  return map(f0, [a, b], (_, i) => (from[0] === to[0] ? from[1] : from[1] * (to[1] / from[1]) ** ((i - from[0]) / (to[0] - from[0]))))
}

/** A median drops single wrong frames, then an average rounds the steps. */
export function smooth(f0: Float64Array, r: Range): Float64Array {
  const near = (src: Float64Array, i: number) => [...src.subarray(Math.max(0, i - 2), i + 3)].filter((hz) => hz > 0)
  const mid = map(f0, r, (hz, i) => (hz > 0 ? near(f0, i).sort((x, y) => x - y)[near(f0, i).length >> 1] : 0))
  return map(mid, r, (hz, i) => (hz > 0 ? near(mid, i).reduce((x, y, _, l) => x + y / l.length, 0) : 0))
}

/** How well each pitch fits the sound, 0 to 1, frame by frame; `bins` pitches from `lo` to `hi`. */
export function likelihood(x: Float32Array, sr: number, hop: number, frames: number, lo: number, hi: number, bins: number): Float32Array {
  const out = new Float32Array(frames * bins)
  const win = Math.round(sr / 60)
  const lags = Array.from({ length: bins }, (_, k) => Math.round(sr / (lo * (hi / lo) ** (k / (bins - 1)))))
  for (let f = 0; f < frames; f++) {
    lags.forEach((lag, k) => {
      const s = Math.round(f * hop - (win + lag) / 2)
      let [ab, aa, bb] = [0, 0, 0]
      // Every other sample is plenty for a picture.
      for (let i = Math.max(0, s); i < s + win && i + lag < x.length; i += 2) {
        ab += x[i] * x[i + lag]
        aa += x[i] * x[i]
        bb += x[i + lag] * x[i + lag]
      }
      out[f * bins + k] = aa * bb > 1e-8 ? Math.max(0, ab / Math.sqrt(aa * bb)) : 0
    })
  }
  return out
}
