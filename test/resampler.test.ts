import { expect, test } from 'vitest'
import { demoProject } from '../src/core/demo'
import { mix, planJobs } from '../src/core/render'
import { decodeWav16, encodeWav, parseFrq } from '../src/core/wav'
import { resample } from '../src/engine/resampler'
import { fakeVoice, loadModule } from './engine'

const oto = { dir: '', file: 'a.wav', alias: 'あ', offset: 20, consonant: 90, cutoff: -900, preutter: 60, overlap: 20 }

test('sings a phrase in tune', async () => {
  const module = await loadModule()
  const wav = encodeWav(fakeVoice())
  const project = demoProject()
  const jobs = planJobs(project, { find: () => oto }, 0, 4)
  let frq: Uint8Array | undefined
  const parts = []
  for (const job of jobs) {
    const r = await resample(module, { wav, frq, args: job.args })
    if (!frq) {
      expect(parseFrq(r.frq!)!.avg).toBeGreaterThan(210)
      expect(parseFrq(r.frq!)!.avg).toBeLessThan(230)
    } else expect(r.frq).toBeUndefined()
    frq ??= r.frq
    parts.push({ phone: job.phone, samples: decodeWav16(r.wav) })
  }
  const { samples, startMs } = mix(parts)
  // First note: beat 2 at 100 BPM, minus its preutterance.
  expect(startMs).toBeCloseTo(600 - 60)
  const at = Math.round((0.6 + 0.35 - startMs / 1000) * 44100)
  const seg = samples.subarray(at, at + 4096)
  let best = 0
  let lag = 0
  for (let l = 60; l < 200; l++) {
    let s = 0
    for (let i = 0; i + l < seg.length; i++) s += seg[i] * seg[i + l]
    if (s > best) [best, lag] = [s, l]
  }
  expect(Math.abs(44100 / lag - 440)).toBeLessThan(6)
}, 30000)
