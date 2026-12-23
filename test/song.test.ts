import { expect, test } from 'vitest'
import { timeline } from '../src/core/pitch'
import { appendProject, dropRests, excerpt, peaksOf, songMap } from '../src/core/song'
import { newId, type Note } from '../src/core/types'
import { emptyProject } from '../src/core/ust'

const n = (lyric: string, length = 480, more: Partial<Note> = {}): Note => ({ id: newId(), lyric, length, tone: 60, ...more })
const all = (list: Note[]) => new Set(list.map((x) => x.id))

test('song time and score position', () => {
  // 0.5 s, then 1 s at half the tempo.
  const map = songMap(timeline([n('a'), n('b', 480, { tempo: 60 })], 120), 120)
  for (const [ms, tick] of [[-100, -96], [0, 0], [250, 240], [500, 480], [1000, 720], [1500, 960], [2500, 1440]]) {
    expect(map.tickAt(ms)).toBeCloseTo(tick)
    expect(map.msAt(tick)).toBeCloseTo(ms)
  }
  const empty = songMap([], 60)
  expect([empty.tickAt(1000), empty.msAt(960)]).toEqual([480, 2000])
})

test('dropping rests keeps tempo changes', () => {
  const list = [n('R'), n('a'), n('R', 240, { tempo: 90 }), n('R'), n('b'), n('R', 1, { tempo: 70 }), n('c', 480, { tempo: 80 })]
  const out = dropRests(list, all(list))
  expect(out.map((x) => [x.lyric, x.tempo])).toEqual([['a', undefined], ['b', 90], ['c', 80]])
  expect(dropRests(list, new Set([list[0].id]))).toHaveLength(6)
  expect(dropRests(list, new Set())).toEqual(list)
})

test('appending keeps the other song at its tempo and with its flags', () => {
  const a = { ...emptyProject(), tempo: 120, notes: [n('a'), n('b', 480, { tempo: 100 })] }
  const b = { ...emptyProject(), tempo: 140, flags: 'g-5', notes: [n('R'), n('c', 480, { flags: 'B0' })] }
  const out = appendProject(a, b)
  expect(out.tempo).toBe(120)
  expect(timeline(out.notes, out.tempo).map((t) => t.tempo)).toEqual([120, 100, 140, 140])
  expect(out.notes.map((x) => x.flags)).toEqual([undefined, undefined, undefined, 'B0g-5'])
  // Same tempo at the seam: nothing to mark.
  expect(appendProject(a, { ...b, tempo: 100 }).notes[2].tempo).toBeUndefined()
  expect(appendProject({ ...a, flags: 'Y0' }, b).notes[3].flags).toBe('B0')
})

test('a part of a song stands alone', () => {
  const p = { ...emptyProject(), tempo: 120, notes: [n('a'), n('b', 480, { tempo: 90 }), n('c'), n('d'), n('e')] }
  const out = excerpt(p, new Set([p.notes[2].id, p.notes[4].id]))
  expect([out.tempo, out.notes.map((x) => x.lyric)]).toEqual([90, ['c', 'd', 'e']])
  const from = excerpt(p, new Set([p.notes[1].id]))
  expect([from.tempo, from.notes[0].tempo]).toEqual([90, undefined])
})

test('peaks', () => {
  const x = new Float32Array(1000)
  x[5] = -0.5
  x[441] = 0.25
  expect([...peaksOf(x, 44100)]).toEqual([0.5, 0.25, 0])
})
