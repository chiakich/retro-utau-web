import { expect, test } from 'vitest'
import { deleteNotes, moveNotes, overlay, place, quantize, resizeNote, splitNote, totalTicks } from '../src/core/edit'
import { splitLyrics, toVcv, romajiToHira } from '../src/core/lyrics'
import { midiToNotes, parseMidi } from '../src/core/midi'
import { encodePitchBend, mode2Cents, timeline, toneName, parseToneName } from '../src/core/pitch'
import { crossfade, envelopeAt, envelopePoints, layout } from '../src/core/timing'
import { isRest, newId, type Note, type Oto } from '../src/core/types'
import { Voicebank } from '../src/core/voicebank'

const n = (lyric: string, length = 480, tone = 60, more: Partial<Note> = {}): Note => ({ id: newId(), lyric, length, tone, ...more })
const show = (l: Note[]) => l.map((x) => `${x.lyric}${x.length}`).join(' ')
const oto = (o: Partial<Oto> = {}): Oto => ({ dir: '', file: 'a.wav', alias: 'あ', offset: 0, consonant: 100, cutoff: 0, preutter: 100, overlap: 20, ...o })
const bank = (o = oto()) => ({ find: () => o })

test('tone names', () => {
  expect(toneName(60)).toBe('C4')
  expect([parseToneName('A4'), parseToneName('Bb3'), parseToneName('x')]).toEqual([69, 58, undefined])
})

test('moving keeps the rest of the song in place', () => {
  const l = [n('a'), n('b'), n('R'), n('c')]
  const out = moveNotes(l, new Set([l[1].id]), 240, 2)
  expect(show(out)).toBe('a480 R240 b480 R240 c480')
  expect(out[2].tone).toBe(62)
  expect(show(moveNotes(l, new Set([l[1].id]), -9999, 0))).toBe('b480 R960 c480')
})

test('an overlay trims what it covers', () => {
  const l = [n('a'), n('b')]
  expect(show(overlay(l, [{ at: 240, note: n('x', 480) }]))).toBe('a240 x480 b240')
  expect(show(overlay([], [{ at: 480, note: n('x') }]))).toBe('R480 x480')
})

test('resize, with and without ripple', () => {
  const l = [n('a'), n('b')]
  expect(show(resizeNote(l, l[0].id, 240, false))).toBe('a240 R240 b480')
  expect(show(resizeNote(l, l[0].id, 240, true))).toBe('a240 b480')
})

test('delete closes up or leaves a rest', () => {
  const l = [n('a'), n('b'), n('c')]
  const ids = new Set([l[1].id])
  expect(show(deleteNotes(l, ids, 'close'))).toBe('a480 c480')
  expect(show(deleteNotes(l, ids, 'rest'))).toBe('a480 R480 c480')
})

test('a tempo on a rest is not lost', () => {
  const l = [n('a'), n('R', 480, 60, { tempo: 90 }), n('b')]
  expect(resizeNote(l, l[0].id, 960, false).at(-1)).toMatchObject({ lyric: 'b', tempo: 90 })
})

test('split and quantize keep the total length', () => {
  const l = [n('a', 470), n('b', 490)]
  expect(totalTicks(splitNote(l, l[0].id, 100))).toBe(960)
  const q = quantize(l, new Set(l.map((x) => x.id)), 240)
  expect(place(q).map((p) => p.at)).toEqual([0, 480])
  expect(totalTicks(q)).toBe(960)
})

test('pitch string', () => {
  expect(encodePitchBend([0, 0, 0, 0, 0])).toBe('AA#4#')
  expect(encodePitchBend([-1, 100])).toBe('//Bk')
})

test('portamento runs from the previous tone to this one without a jump', () => {
  const l = [n('a', 480, 60), n('b', 480, 64, { pitch: { x: -50, y: 0, segs: [{ w: 100, y: 0, m: '' }] } })]
  const tl = timeline(l, 120)
  expect(mode2Cents(tl, 1, 400)).toBeCloseTo(6000)
  expect(mode2Cents(tl, 1, 499.999)).toBeCloseTo(6200, 0)
  expect(mode2Cents(tl, 1, 500)).toBeCloseTo(6200, 0)
  expect(mode2Cents(tl, 1, 600)).toBeCloseTo(6400)
})

test('preutterance is cut to half of the previous note, and STP makes up for it', () => {
  const { phones } = layout([n('a', 96), n('b')], 120, bank())
  const p = phones[1]!
  expect(p.pre - p.ovl).toBeCloseTo(50)
  expect(p.pre + p.stp).toBeCloseTo(100)
  expect(p.pre / p.ovl).toBeCloseTo(5)
})

test('neighbours overlap by exactly the overlap value', () => {
  const { phones } = layout([n('a'), n('b')], 120, bank())
  const [a, b] = phones.map((p) => p!)
  const endOfA = a.start - a.pre + a.length
  expect(endOfA - (b.start - b.pre)).toBeCloseTo(20)
  const [ea, eb] = [0, 1].map((i) => crossfade(phones, i, 'p2p3')!)
  for (const t of [2, 10, 18]) {
    const sum = envelopeAt(envelopePoints(ea, a.length), a.length - 20 + t) + envelopeAt(envelopePoints(eb, b.length), t)
    expect(sum).toBeCloseTo(1)
  }
})

test('envelope order for very short notes', () => {
  const pts = envelopePoints({ p1: 0, p2: 5, p3: 35, p4: 0, v1: 0, v2: 100, v3: 100, v4: 0 }, 20)
  expect(pts.every(([x], i) => i === 0 || x >= pts[i - 1][0])).toBe(true)
  expect(pts.at(-1)![0]).toBe(20)
})

test('lyrics', () => {
  expect(splitLyrics('きゃらめる')).toEqual(['きゃ', 'ら', 'め', 'る'])
  expect(splitLyrics('a b')).toEqual(['a', 'b'])
  expect(['shi', 'kya', 'tsu', 'n', 'fa', 'xyz'].map(romajiToHira)).toEqual(['し', 'きゃ', 'つ', 'ん', 'ふぁ', 'xyz'])
  expect(toVcv(['さ', 'く', 'R', 'ら', 'ん'], (l) => isRest({ lyric: l }), () => true)).toEqual(['- さ', 'a く', 'R', '- ら', 'a ん'])
})

test('voicebank lookup', async () => {
  const blob = (s: string) => new Blob([s])
  const b = await Voicebank.load('id', 'x', [
    { path: 'character.txt', blob: blob('name=Test\nimage=a.bmp') },
    { path: 'oto.ini', blob: blob('か\u3099.wav=が,10,20,-300,40,5\nka.wav=か,1,2,3,4,5\n') },
    { path: 'High/oto.ini', blob: blob('ka.wav=か_H,1,2,3,4,5\n') },
    { path: 'prefix.map', blob: blob('C5\t\t_H\n') },
    { path: 'が.wav', blob: blob('') },
    { path: 'ka.wav', blob: blob('') },
    { path: 'High/ka.wav', blob: blob('') },
    { path: 'extra.wav', blob: blob('') },
  ])
  expect(b.info.name).toBe('Test')
  // macOS writes decomposed kana file names.
  expect(b.wavOf(b.find('が', 60)!)?.path).toBe('が.wav')
  expect(b.find('か', 60)?.dir).toBe('')
  expect(b.find('か', 72)?.dir).toBe('High')
  expect(b.find('?か', 72)?.dir).toBe('')
  expect(b.find('extra', 60)?.file).toBe('extra.wav')
  expect(b.find('ない', 60)).toBeUndefined()
})

test('MIDI import', () => {
  const track = [
    0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, // 120 BPM
    0, 0xff, 0x05, 2, 0x6c, 0x61, // lyric "la"
    0, 0x90, 60, 100, 0x60, 60, 0, // running status note off
    0x60, 0x90, 64, 100, 0, 67, 100, 0x60, 0x80, 64, 0, 0, 67, 0,
    0, 0xff, 0x2f, 0,
  ]
  const bytes = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track])
  const song = parseMidi(bytes)
  const { notes, tempo } = midiToNotes(song, song.tracks[0])
  expect(tempo).toBe(120)
  expect(show(notes)).toBe('la480 R480 あ480')
  expect(notes[2].tone).toBe(67)
})

test('a remote sample is loaded once, on first use', async () => {
  let loads = 0
  const load = async () => { loads++; return new Blob(['x']) }
  const b = await Voicebank.load('id', 'x', [{ path: 'oto.ini', blob: new Blob(['a.wav=あ,1,2,3,4,5\n']) }, { path: 'a.wav', load }])
  expect(b.find('あ', 60)?.file).toBe('a.wav')
  expect(loads).toBe(0)
  await Promise.all([b.read('a.wav'), b.read('A.wav')])
  await b.read('a.wav')
  expect(loads).toBe(1)
  expect(await b.read('none.wav')).toBeUndefined()
})
