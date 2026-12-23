import { expect, test } from 'vitest'
import { outputSamples, progressLine, resamplerLog, resamplerOutput, wavtoolLines } from '../src/core/batlog'
import { planJobs } from '../src/core/render'
import { newId, type Note, type Oto } from '../src/core/types'
import { emptyProject } from '../src/core/ust'

// Lines recorded from UTAU 0.4.19: "ま" on G4, 240 ticks at 90 BPM, between rests.
const MA: Oto = { dir: '', file: 'ma.wav', alias: 'ま', offset: 195, consonant: 165, cutoff: -1545, preutter: 105, overlap: 35 }
const note = (lyric: string, length: number, tone = 60): Note => ({ id: newId(), lyric, length, tone, modulation: 0 })
const plan = (length: number, preutter: number) => {
  const project = { ...emptyProject(), tempo: 90, notes: [note('R', 480), note('ま', length, 67), note('R', 480)] }
  return planJobs(project, { find: () => ({ ...MA, preutter }) })[0]
}

test('progress bar rounds like the original', () => {
  expect([3, 5, 7, 422].map((i) => progressLine(i, 422))).toEqual([
    `${'-'.repeat(40)}(3/422)`, `${'-'.repeat(40)}(5/422)`, `#${'-'.repeat(39)}(7/422)`, `${'#'.repeat(40)}(422/422)`,
  ])
})

test('asks for the same lengths as the original', () => {
  expect([[240, 105], [240, 30], [240, 70], [960, 25]].map(([l, p]) => plan(l, p).args[4])).toEqual(['500', '400', '450', '1400'])
  expect(plan(240, 105).args.slice(0, 7)).toEqual(['G4', '100', '', '195', '500', '165', '-1545'])
})

test('prints the numbers the original printed', () => {
  const log = resamplerLog(plan(240, 105), 2, { hz: 349.986, samples: 80000 })
  expect([...log.head, ...log.tail]).toEqual(expect.arrayContaining([
    ':1.0000', '終りのブランク 0.000', 'ボリューム 1.000%', 'モジュレーション 0.000%', '349.986Hz→391.995Hz',
    'filter low=387.000Hz factor=9 gen=1.00 fce=1.00 ', '長さ 22094 → 22094', 'tempo 1.000000 ', ' fixed_len 7276.500000 ', ' velocity 1.000000',
  ]))
  expect([log.counter(0), log.counter(1), log.counter(85)]).toEqual(['34 -> 0  ', '35 -> 1  ', '119 -> 85  '])
  expect(wavtoolLines(outputSamples(500))[1]).toBe('infile_size:44224')
  expect(wavtoolLines(outputSamples(1400))[1]).toBe('infile_size:123604')
  expect(wavtoolLines()[1]).toBe('infile_size:36')
})

// From a screenshot of UTAU 0.4.19 rendering long notes on a short sample.
test('reports the stretch of a short sample like the original', () => {
  const base = plan(240, 105)
  const at = (length: string) => resamplerLog({ ...base, args: ['C5', '100', '', '2', length, '52', '3042.9', '100', '0', '!120', 'AA'] as typeof base.args }, 2, { hz: 206.426, samples: 88 + 141667 })
  expect(at('4300').head.slice(5)).toEqual(['長さ 7474 → 189674', 'tempo 36.168333 ', ' fixed_len 2293.200000 ', ' fixed_len2 2293.200000 ', ' velocity 1.000000', '処理開始'])
  expect(at('1750').head.slice(5, 7)).toEqual(['長さ 7474 → 77219', 'tempo 14.462226 '])
  expect(at('1750').counter(168)).toBe('21 -> 168  ')
})

test('counters overwrite themselves, everything else stays', () => {
  const log = resamplerLog(plan(240, 105), 2, { hz: 349.986, samples: 80000 })
  const out = resamplerOutput(log)
  expect(out.filter((l) => !l.over).map((l) => l.text)).toEqual([...log.head, ...log.tail])
  const over = out.filter((l) => l.over).map((l) => l.text)
  // Every frame is counted, as recorded: 33 -> 0, 34 -> 0, 35 -> 1 ... 119 -> 85, then 16->0, 21->5 ... 56->40.
  expect(over.slice(0, 3)).toEqual(['33 -> 0  ', '34 -> 0  ', '35 -> 1  '])
  expect(over.slice(86, 90)).toEqual(['119 -> 85  ', '16->0 ', '21->5 ', '26->10 '])
  expect([over.length, over.at(-1)]).toEqual([96, '56->40 '])
})

// The whole block of that note as recorded; the order of the parameters is from the screenshot.
test('prints a note line by line like the original', () => {
  const kept = resamplerOutput(resamplerLog(plan(240, 105), 2, { hz: 349.986, samples: 80000 })).filter((l) => !l.over).map((l) => l.text)
  expect(kept.slice(0, -1)).toEqual([
    ':1.0000', '終りのブランク 0.000', 'ボリューム 1.000%', 'モジュレーション 0.000%', '349.986Hz→391.995Hz',
    '長さ 22094 → 22094', 'tempo 1.000000 ', ' fixed_len 7276.500000 ', ' fixed_len2 7276.500000 ', ' velocity 1.000000',
    '処理開始', 'filter low=387.000Hz factor=9 gen=1.00 fce=1.00 ', 'フィルタ中', '完了しました。',
  ])
  expect(kept.at(-1)).toMatch(/^生成ファイル：C:\\Users\\test\\AppData\\Local\\Temp\\utau1\\temp\.cache\\2_ま_G4_\w{6}\.wav$/)
})
