import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The glue is built for workers only; it just needs `self.location`.
;(globalThis as { self?: unknown }).self ??= { location: { href: 'file:///' } }

export const loadModule = () =>
  WebAssembly.compile(readFileSync(fileURLToPath(new URL('../src/engine/wasm/retrores.wasm', import.meta.url))))

/** A sawtooth-like vowel with a noise consonant in front. */
export function fakeVoice(hz = 220, seconds = 1): Float32Array {
  const x = new Float32Array(44100 * seconds)
  let seed = 1
  for (let i = 0; i < x.length; i++) {
    const t = i / 44100
    if (t < 0.08) {
      seed = (seed * 1103515245 + 12345) % 2147483648
      x[i] = (seed / 1073741824 - 1) * 0.1
    } else for (let h = 1; h <= 12; h++) x[i] += (0.25 / h) * Math.sin(2 * Math.PI * hz * h * t)
  }
  return x
}
