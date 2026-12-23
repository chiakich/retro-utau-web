export function encodeWav(x: Float32Array, sr = 44100): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(44 + x.length * 2)
  const v = new DataView(buf)
  const tag = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  tag(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); tag(8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  tag(36, 'data'); v.setUint32(40, x.length * 2, true)
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true)
  return new Uint8Array(buf)
}

/** Mono 16-bit data of the resampler's own output. */
export function decodeWav16(b: Uint8Array): Float32Array<ArrayBuffer> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out = new Float32Array((b.length - 44) >> 1)
  for (let i = 0; i < out.length; i++) out[i] = v.getInt16(44 + i * 2, true) / 32768
  return out
}

export interface FrqTrack {
  hop: number
  avg: number
  f0: Float64Array
  amp: Float64Array
}

export function parseFrq(b: Uint8Array): FrqTrack | undefined {
  if (b.length < 40 || new TextDecoder().decode(b.subarray(0, 8)) !== 'FREQ0003') return undefined
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const n = Math.min(v.getInt32(36, true), Math.floor((b.length - 40) / 16))
  const f0 = new Float64Array(Math.max(0, n))
  const amp = new Float64Array(f0.length)
  for (let i = 0; i < n; i++) {
    f0[i] = v.getFloat64(40 + i * 16, true)
    amp[i] = v.getFloat64(48 + i * 16, true)
  }
  return { hop: v.getInt32(8, true), avg: v.getFloat64(12, true), f0, amp }
}

export function encodeFrq({ hop, avg, f0, amp }: FrqTrack): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(40 + f0.length * 16)
  const v = new DataView(out.buffer)
  out.set(new TextEncoder().encode('FREQ0003'))
  v.setInt32(8, hop, true); v.setFloat64(12, avg, true); v.setInt32(36, f0.length, true)
  for (let i = 0; i < f0.length; i++) {
    v.setFloat64(40 + i * 16, f0[i], true)
    v.setFloat64(48 + i * 16, amp[i] ?? 0, true)
  }
  return out
}

export function wavRate(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let o = 12; o + 16 <= b.length; o += 8 + v.getUint32(o + 4, true) + (v.getUint32(o + 4, true) & 1)) {
    if (String.fromCharCode(...b.subarray(o, o + 4)) === 'fmt ') return v.getUint32(o + 12, true)
  }
  return 44100
}

/** Sample frames in a WAV file, from its header. */
export function wavFrames(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let block = 2
  for (let o = 12; o + 8 <= b.length; ) {
    const id = String.fromCharCode(...b.subarray(o, o + 4))
    const size = v.getUint32(o + 4, true)
    if (id === 'fmt ') block = v.getUint16(o + 20, true) || 2
    if (id === 'data') return Math.floor(Math.min(size, b.length - o - 8) / block)
    o += 8 + size + (size & 1)
  }
  return 0
}
