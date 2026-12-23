import { expect, test } from 'vitest'
import { Voicebank, type BankFile } from '../src/core/voicebank'
import { encodeWav, parseFrq } from '../src/core/wav'
import { resample } from '../src/engine/resampler'
import { makeTables } from '../src/engine/tables'
import { fakeVoice, loadModule } from './engine'

const wav = (hz: number) => new Blob([encodeWav(fakeVoice(hz)) as BlobPart])
const never = new AbortController().signal

test('tables are made for each sample, and a broken one does not stop the rest', async () => {
  const module = await loadModule()
  const analyse = async (w: Uint8Array) => (await resample(module, { wav: w, args: ['C4', '100', 'G', '0', '50', '0', '0', '100', '0', '!120', 'AA'] })).frq!
  const bank = await Voicebank.load('t', 't', [
    { path: 'a.wav', blob: wav(220) },
    { path: 'sub/B.WAV', blob: wav(330) },
    { path: 'bad.wav', blob: new Blob(['not a wav']) },
    // The table keeps the name it already has.
    { path: 'A_wav.frq', blob: new Blob(['old']) },
  ])
  const saved: BankFile[] = []
  const seen: number[] = []
  const failed = await makeTables(bank, bank.samples(), { analyse, save: async (f) => saved.push(f), width: 2, signal: never, progress: (n) => seen.push(n) })
  expect(failed).toEqual(['bad.wav'])
  expect(saved.map((f) => f.path).sort()).toEqual(['A_wav.frq', 'sub/B_WAV.frq'])
  expect(seen).toEqual([1, 2, 3])
  const avg = async (p: string) => parseFrq(new Uint8Array(await (await bank.read(p))!.arrayBuffer()))!.avg
  expect(Math.abs((await avg('a_wav.frq')) - 220)).toBeLessThan(5)
  expect(Math.abs((await avg('sub/B_WAV.frq')) - 330)).toBeLessThan(5)
})

test('stopping keeps finished tables; a failed save ends the work', async () => {
  const files = Array.from({ length: 6 }, (_, i) => ({ path: `${i}.wav`, blob: new Blob(['x']) }))
  const analyse = async () => new Uint8Array([1])
  const bank = await Voicebank.load('t', 't', files)
  const ctl = new AbortController()
  await expect(makeTables(bank, bank.samples(), { analyse, save: async () => {}, width: 1, signal: ctl.signal, progress: (n) => n === 2 && ctl.abort() })).rejects.toThrow()
  expect(bank.samples().filter((p) => bank.file(p.replace('.wav', '_wav.frq')))).toEqual(['0.wav', '1.wav'])

  const full = await Voicebank.load('t', 't', files)
  let tries = 0
  await expect(makeTables(full, full.samples(), { analyse, save: async () => { tries++; throw new Error('full') }, width: 2, signal: never })).rejects.toThrow('full')
  expect(tries).toBeLessThan(3)
  expect(full.file('0_wav.frq')).toBeUndefined()
})

test('nothing is reported after a stop, even with saves and downloads under way', async () => {
  const files = [0, 1, 2].map((i) => ({ path: `${i}.wav`, blob: new Blob(['x']) }))
  const bank = await Voicebank.load('t', 't', [...files, { path: '3.wav', load: () => new Promise<Blob>(() => {}) }])
  const ctl = new AbortController()
  let ended = false
  let late = 0
  const save = async (f: BankFile) => {
    await new Promise((r) => setTimeout(r, f.path.startsWith('0') ? 5 : 40))
    if (f.path.startsWith('0')) ctl.abort()
  }
  await expect(makeTables(bank, bank.samples(), { analyse: async () => new Uint8Array([1]), save, width: 4, signal: ctl.signal, progress: () => { if (ended) late++ } })).rejects.toThrow()
  ended = true
  await new Promise((r) => setTimeout(r, 60))
  expect(late).toBe(0)
  expect(bank.file('1_wav.frq')).toBeDefined()
})
