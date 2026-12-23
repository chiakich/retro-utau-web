import { expect, test } from 'vitest'
import { bakeMode2, bendAt, bendStep, clearBend, drawBend, smoothBend } from '../src/core/mode1'
import { MtcReader } from '../src/core/mtc'
import { timeline } from '../src/core/pitch'
import { parsePlugin, pluginInput, pluginRange, pluginResult, toPluginNote } from '../src/core/plugin'
import { alignPhases, phaseMatch, type Part } from '../src/core/phase'
import { mix, planJobs } from '../src/core/render'
import { acceptFit, crossfade, layout } from '../src/core/timing'
import { DEFAULT_VIBRATO, newId, type Note, type Oto } from '../src/core/types'
import { emptyProject, parseUst, serializeUst } from '../src/core/ust'

const OTO: Oto = { dir: '', file: 'a.wav', alias: 'あ', offset: 0, consonant: 100, cutoff: -900, preutter: 120, overlap: 40 }
const bank = { find: () => OTO }
const note = (length: number, tone = 60, more: Partial<Note> = {}): Note => ({ id: newId(), lyric: 'あ', length, tone, modulation: 0, ...more })
const rest = (length: number): Note => ({ id: newId(), lyric: 'R', length, tone: 60 })
const song = (notes: Note[], more = {}) => ({ ...emptyProject(), tempo: 120, notes, ...more })

test('a Mode1 line bends every note it crosses, and only those', () => {
  const notes = [note(480, 60), note(480, 62), note(480, 64)]
  const tl = timeline(notes, 120)
  const out = drawBend(notes, tl, { ms: 250, cents: 6000 }, { ms: 750, cents: 6200 })
  expect(out[2]).toBe(notes[2])
  const heard = (i: number, ms: number) => out[i].tone * 100 + bendAt(out[i], 120, ms - tl[i].start)
  expect(heard(0, 375)).toBeCloseTo(6050, -1)
  expect(heard(1, 625)).toBeCloseTo(6150, -1)
  // Nothing was drawn on the first quarter second.
  expect(heard(0, 100)).toBe(6000)
  // Drawing right to left gives the same curve.
  const back = drawBend(notes, tl, { ms: 750, cents: 6200 }, { ms: 250, cents: 6000 })
  expect(back[0].pitchBend).toEqual(out[0].pitchBend)
})

test('a phrase can be bent before its first beat', () => {
  const notes = [rest(480), note(480, 60)]
  const out = drawBend(notes, timeline(notes, 120), { ms: 400, cents: 5800 }, { ms: 600, cents: 6000 }, 150)
  expect(out[0]).toBe(notes[0])
  expect(out[1].pbStart).toBeLessThanOrEqual(-95)
  expect(bendAt(out[1], 120, -50)).toBeCloseTo(-150, -1)
  expect(clearBend(out[1])).toEqual(notes[1])
  expect(smoothBend(out[1]).pitchBend).toHaveLength(out[1].pitchBend!.length)
})

test('Mode2 written out as Mode1 asks the resampler for the same pitch', () => {
  const pitch = { x: -40, y: 0, segs: [{ w: 80, y: 0, m: '' as const }] }
  const notes = [rest(480), note(480, 60, { pitch }), note(960, 67, { pitch, vibrato: DEFAULT_VIBRATO }), rest(480)]
  const mode2 = song(notes)
  const mode1 = { ...mode2, mode2: false, notes: bakeMode2(mode2, bank, new Set(notes.map((n) => n.id))) }
  const cents = (s: string) => {
    const B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    const out: number[] = []
    for (const m of s.matchAll(/([A-Za-z0-9+/]{2})(?:#(\d+)#)?/g)) {
      const v = B.indexOf(m[1][0]) * 64 + B.indexOf(m[1][1])
      out.push(...Array<number>(1 + Number(m[2] ?? 0)).fill(v > 2047 ? v - 4096 : v))
    }
    return out
  }
  planJobs(mode2, bank).forEach((job, i) => {
    const a = cents(job.args[10])
    const b = cents(planJobs(mode1, bank)[i].args[10])
    expect(b).toHaveLength(a.length)
    // The last points lie past the audible end.
    a.slice(0, -3).forEach((v, k) => expect(Math.abs(v - b[k])).toBeLessThan(12))
  })
  // It also survives a trip through a file.
  expect(parseUst(serializeUst(mode1)).notes[1].pitchBend).toEqual(mode1.notes[1].pitchBend)
  expect(bendStep(120)).toBeCloseTo(5.208, 3)
})

test('ACPT writes the fitted timing down without changing the sound', () => {
  const notes = [note(480), note(60), note(480, 60, { velocity: 150 })]
  const before = layout(notes, 120, bank)
  const fixed = notes.map((n, i) => acceptFit(n, before.phones[i]))
  expect(fixed[2].preutter).toBeLessThan(OTO.preutter)
  const after = layout(fixed, 120, bank)
  after.phones.forEach((p, i) => {
    expect(p!.pre).toBeCloseTo(before.phones[i]!.pre, 1)
    expect(p!.ovl).toBeCloseTo(before.phones[i]!.ovl, 1)
    expect(p!.stp).toBeCloseTo(before.phones[i]!.stp, 1)
    expect(p!.length).toBeCloseTo(before.phones[i]!.length, 1)
  })
})

test('MTC quarter frames and full frames give the same clock', () => {
  const r = new MtcReader()
  // 01:02:03:04 at 25 fps.
  const pieces = [4, 0, 3, 0, 2, 0, 1, 2].map((v, i) => [0xf1, (i << 4) | v])
  const ms = ((62 * 60 + 3) * 1000) + 160
  expect(r.read(pieces[3])).toBeUndefined()
  const out = pieces.map((p) => r.read(p))
  expect(out.slice(0, 7).every((v) => v === undefined)).toBe(true)
  expect(out[7]).toBeCloseTo(ms + 70, 5)
  expect(r.read([0xf0, 0x7f, 0x7f, 1, 1, 0x21, 2, 3, 4, 0xf7])).toBeCloseTo(ms, 5)
  // Drop-frame: 00:10:00;00 is ten real minutes, within a frame.
  expect(Math.abs(r.read([0xf0, 0x7f, 0x7f, 1, 1, 0x40, 10, 0, 0, 0xf7])! - 600000)).toBeLessThan(1)
  expect(r.read([0x90, 60, 100])).toBeUndefined()
})

test('plugin headers', () => {
  const p = parsePlugin('// @name 移八度\n// @option semi number -12 半音數\n// @option on check true\n// @option s text "a b" 前綴 字\nfunction main() {}')
  expect(p.name).toBe('移八度')
  expect(p.options).toEqual([
    { key: 'semi', type: 'number', value: -12, label: '半音數' }, { key: 'on', type: 'check', value: true, label: 'on' },
    { key: 's', type: 'text', value: 'a b', label: '前綴 字' },
  ])
})

test('a plugin sees UST keys, and its answer replaces the selection', () => {
  const notes = [note(480), note(240, 62, { lyric: '1', flags: '5', vibrato: DEFAULT_VIBRATO }), rest(120), note(480, 64)]
  const p = song(notes)
  const range = pluginRange(notes, new Set([notes[1].id, notes[2].id]))
  expect(range).toEqual([1, 3])
  const input = pluginInput(p, range, 'x', {})
  expect(input.notes[0]).toMatchObject({ Length: 240, Lyric: '1', NoteNum: 62, Flags: '5', VBR: '65,180,35,20,20,0,0,0' })
  expect([input.prev!.Length, input.next!.NoteNum]).toEqual([480, 64])
  // Unchanged notes come back equal, apart from their ids.
  const same = pluginResult(p, range, input.notes)
  expect(same.changed.map(toPluginNote)).toEqual(input.notes)
  const more = pluginResult(p, range, [{ Length: 100, Lyric: 'か\n[#0009]', NoteNum: 200, 'a=b': 1 }])
  expect(more.notes).toHaveLength(3)
  expect(more.changed[0]).toMatchObject({ length: 100, lyric: 'か [#0009]', tone: 107 })
  expect(more.changed[0].extra).toBeUndefined()
  expect(() => pluginResult(p, range, undefined)).toThrow()
  expect(() => pluginResult(p, range, [null])).toThrow()
})

/** The auto-fit formula given at utaudb.sakura.ne.jp and nhp.utau.us. */
test('auto-fit follows the published formula', () => {
  const [PRE, OVE, LEN] = [300, 60, 250]
  const oto = { ...OTO, preutter: PRE, overlap: OVE }
  const { phones } = layout([note(240), note(480)], 120, { find: () => oto })
  const pre = ((LEN / 2) * PRE) / (PRE - OVE)
  expect(phones[1]!.pre).toBeCloseTo(pre, 6)
  expect(phones[1]!.ovl).toBeCloseTo(((LEN / 2) * OVE) / (PRE - OVE), 6)
  expect(phones[1]!.stp).toBeCloseTo(PRE - pre, 6)
})

test('OPT finds the STP that puts overlapping notes in phase', () => {
  // The second sample runs half a period behind, so the joint cancels.
  const sing = (hz: number, phase: number) => Float32Array.from({ length: 44100 }, (_, k) => Math.sin((2 * Math.PI * hz * k) / 44100 + phase))
  const hz = 261.6256
  let notes = [note(480), note(480), note(480)]
  const phase = [0, 2.6, 5]
  const parts = (): Part[] => layout(notes, 120, bank).phones.map((p, i) => ({ phone: { ...p!, envelope: crossfade(layout(notes, 120, bank).phones, i, 'p2p3')! }, samples: sing(hz, phase[i]) }))
  const dip = () => {
    const { samples, startMs } = mix(parts())
    const rms = (ms: number) => { const a = Math.round((ms - startMs) * 44.1); return Math.hypot(...samples.subarray(a, a + 169)) }
    return Math.min(...[1, 2].map((i) => rms(500 * i - OTO.preutter + OTO.overlap / 2 - 2) / rms(500 * i - 300)))
  }
  const before = dip()
  const stp = alignPhases(parts(), () => true)
  notes = notes.map((n) => ({ ...n, stp: stp.get(n.id) }))
  expect(before).toBeLessThan(0.75)
  expect(dip()).toBeGreaterThan(0.97)
  for (const v of stp.values()) expect(v).toBeLessThan(1000 / hz)
  const [a, b, c] = parts()
  expect(Math.min(phaseMatch(a, b)!, phaseMatch(b, c)!)).toBeGreaterThan(0.98)
  // Nothing is left to do, and an unselected note is never touched.
  expect(alignPhases(parts(), () => true).size).toBe(0)
  expect(alignPhases(parts(), () => false).size).toBe(0)
})
