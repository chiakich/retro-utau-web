import { expect, test } from 'vitest'
import { decodeText, encodeSjis, fixZipName } from '../src/core/encoding'
import { encodeUst, parseUst } from '../src/core/ust'

const UST = `[#VERSION]
UST Version1.2
[#SETTING]
Tempo=90.00
Tracks=1
ProjectName=テスト
VoiceDir=%VOICE%uta
Mode2=True
Tool1=wavtool.exe
[#0000]
Length=480
Lyric=R
NoteNum=60
PreUtterance=
[#0001]
Length=240
Lyric=a か
NoteNum=67
PreUtterance=
Envelope=0,5,35,0,100,90,0,%,10,20,110
PBS=-40;-5
PBW=30,50
PBY=12
PBM=s,
VBR=65,180,35,20,20,0,0,0
$custom=1
[#TRACKEND]
`

test('reads every field and keeps unknown ones', () => {
  const p = parseUst(UST)
  expect(p).toMatchObject({ name: 'テスト', tempo: 90, mode2: true, extra: [['Tool1', 'wavtool.exe']] })
  expect(p.notes[1]).toMatchObject({
    lyric: 'a か', length: 240, tone: 67,
    envelope: { p1: 0, p2: 5, p3: 35, p4: 10, p5: 20, v3: 90, v5: 110 },
    pitch: { x: -40, y: -5, segs: [{ w: 30, y: 12, m: 's' }, { w: 50, y: 0, m: '' }] },
    vibrato: { length: 65, cycle: 180, depth: 35 },
    extra: [['$custom', '1']],
  })
  expect(p.notes[1].preutter).toBeUndefined()
})

test('survives a Shift_JIS round trip', () => {
  const p = parseUst(UST)
  const { bytes, encoding } = encodeUst(p)
  expect(encoding).toBe('Shift_JIS')
  const strip = (x: typeof p) => ({ ...x, notes: x.notes.map((n) => ({ ...n, id: 0 })) })
  expect(strip(parseUst(bytes))).toEqual(strip(p))
})

test('falls back to UTF-8 for text outside Shift_JIS', () => {
  const p = { ...parseUst(UST), name: '你们' }
  const { bytes, encoding } = encodeUst(p)
  expect(encoding).toBe('UTF-8')
  expect(parseUst(bytes).name).toBe('你们')
})

test('rejects other files', () => expect(() => parseUst('hello')).toThrow())

test('Shift_JIS encoder matches the decoder', () => {
  const s = 'あア漢字ｱ①髙~\\'
  expect(decodeText(encodeSjis(s)!, 'shift_jis')).toBe(s)
  const raw = String.fromCharCode(...encodeSjis('音源/あ.wav')!)
  expect(fixZipName(raw)).toBe('音源/あ.wav')
})
