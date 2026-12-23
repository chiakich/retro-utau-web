import { expect, test } from 'vitest'
import { FACTORY, isFactoryEnvelope, withDefaults } from '../src/core/defaults'
import { average, bridge, drawLine, likelihood, scale, smooth, unvoice } from '../src/core/frq'
import { DEFAULT_ENVELOPE, DEFAULT_PITCH, type Note } from '../src/core/types'
import { formatPrefixMap, parsePrefixMap, Voicebank } from '../src/core/voicebank'
import { decodeWav16, encodeFrq, encodeWav, parseFrq, wavRate } from '../src/core/wav'
import { resample } from '../src/engine/resampler'
import { fakeVoice, loadModule } from './engine'

const hz = (...v: number[]) => Float64Array.from(v)

test('pitch table edits', () => {
  const f = hz(0, 200, 100, 200, 0, 0, 400, 0)
  expect([...scale(f, [2, 3], 2)]).toEqual([0, 200, 200, 200, 0, 0, 400, 0])
  expect([...unvoice(f, [1, 3])]).toEqual([0, 0, 0, 200, 0, 0, 400, 0])
  expect(average(f)).toBe(225)
  expect(average(hz(0, 0))).toBe(0)
  const b = bridge(f, [4, 6])
  expect(b[4]).toBeCloseTo(200 * 2 ** (1 / 3))
  expect(b[5]).toBeCloseTo(200 * 2 ** (2 / 3))
  // With voice on one side only, that pitch is held.
  expect([...bridge(f, [7, 8])].at(-1)).toBeCloseTo(400)
  expect(bridge(f, [0, 1])[0]).toBeCloseTo(200)
  expect([...drawLine(f, [6, 400], [4, 100])].slice(3, 8)).toEqual([200, 100, 200, 400, 0])
  // One frame an octave off disappears; silence stays silent.
  expect([...smooth(hz(0, 200, 200, 400, 200, 200), [0, 6])]).toEqual([0, 200, 200, 200, 200, 200])
})

test('a pitch table survives a round trip, and the resampler obeys an edited one', async () => {
  const module = await loadModule()
  const wav = encodeWav(fakeVoice(220))
  expect(wavRate(wav)).toBe(44100)
  const args = (flags: string) => ['A3', '100', flags, '100', '500', '50', '-800', '100', '0', '!120', 'AA']
  const { frq } = await resample(module, { wav, args: args('') })
  const track = parseFrq(frq!)!
  expect([...encodeFrq(track)]).toEqual([...frq!])
  const sing = async (t: typeof track) => decodeWav16((await resample(module, { wav, frq: encodeFrq(t), args: args('') })).wav)
  const pitchOf = (x: Float32Array) => {
    const r = Array.from({ length: 501 }, (_, l) => x.subarray(9000, 12000).reduce((s, v, i) => s + v * x[9000 + i + l], 0))
    const top = Math.max(...r.slice(70))
    // The first of the peaks that are about equally high.
    return 44100 / r.findIndex((v, l) => l >= 70 && v > top * 0.9 && v >= r[l - 1] && v >= (r[l + 1] ?? 0))
  }
  expect(Math.abs(pitchOf(await sing(track)) - 220)).toBeLessThan(4)
  // Told that the voice is lower than it is, it raises it by as much.
  const wrong = (k: number) => { const f0 = scale(track.f0, [0, track.f0.length], k); return { ...track, f0, avg: average(f0) } }
  expect(Math.abs(pitchOf(await sing(wrong(0.9))) - 220 / 0.9)).toBeLessThan(5)
  expect(Math.abs(pitchOf(await sing(wrong(0.5))) - 440)).toBeLessThan(8)
  // Asked to look again, it finds the right pitch.
  const again = await resample(module, { wav, frq: encodeFrq(wrong(0.5)), args: args('G') })
  expect(parseFrq(again.frq!)!.avg).toBeCloseTo(track.avg)
}, 30000)

test('the pitch picture peaks at the real pitch', () => {
  const bins = 97
  const map = likelihood(fakeVoice(220, 0.5), 44100, 256, 60, 150, 600, bins)
  const row = [...map.subarray(40 * bins, 41 * bins)]
  const at = row.indexOf(Math.max(...row))
  expect(Math.abs(150 * 4 ** (at / (bins - 1)) - 220)).toBeLessThan(5)
  expect(Math.max(...row)).toBeGreaterThan(0.95)
})

test('prefix.map', async () => {
  const map = new Map([[72, { prefix: '', suffix: '↑' }], [60, { prefix: 'low ', suffix: '' }]])
  const text = formatPrefixMap(map)
  expect(text.split('\r\n')).toHaveLength(85)
  expect(text.startsWith('B7\t\t\r\n')).toBe(true)
  const back = parsePrefixMap(text)
  expect(back.get(72)).toEqual({ prefix: '', suffix: '↑' })
  expect(back.get(60)).toEqual({ prefix: 'low ', suffix: '' })
  expect(back.size).toBe(84)
  const bank = await Voicebank.load('x', 'x', [
    { path: 'oto.ini', blob: new Blob(['a.wav=a,0,0,0,0,0\r\nb.wav=a_C5,0,0,0,0,0\r\n']) }, { path: 'a.wav', blob: new Blob() }, { path: 'b.wav', blob: new Blob() },
  ])
  expect(bank.find('a', 72)!.file).toBe('a.wav')
  bank.prefixMap = new Map([[72, { prefix: '', suffix: '_C5' }]])
  expect(bank.find('a', 72)!.file).toBe('b.wav')
  expect(bank.find('?a', 72)!.file).toBe('a.wav')
  expect(parsePrefixMap(await bank.prefixMapFile().blob.text()).get(72)!.suffix).toBe('_C5')
})

test('note defaults', () => {
  const n: Note = { id: 1, lyric: 'あ', length: 480, tone: 60 }
  expect(withDefaults(n, FACTORY)).toEqual({ ...n, modulation: 0 })
  const env = { ...DEFAULT_ENVELOPE, p2: 20 }
  const d = { ...FACTORY, intensity: 80, flags: 'g-5', envelope: env, autoPitch: true }
  expect(withDefaults({ ...n, vibrato: FACTORY.vibrato }, d)).toEqual({ ...n, modulation: 0, intensity: 80, flags: 'g-5', envelope: env, pitch: DEFAULT_PITCH, vibrato: FACTORY.vibrato })
  expect(withDefaults({ ...n, lyric: 'R' }, d)).toEqual({ ...n, lyric: 'R' })
  expect([isFactoryEnvelope(env), isFactoryEnvelope({ ...DEFAULT_ENVELOPE })]).toEqual([false, true])
})
