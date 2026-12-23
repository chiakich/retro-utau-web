import { strToU8, zipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vitest'
import { HttpError, isPacked, readPacked, spans, type PackedFile, type VoiceFile } from '../src/core/remote'

afterEach(() => { vi.unstubAllGlobals() })

const names = ['a.wav', 'b.wav', 'c.wav']
const zip = zipSync(Object.fromEntries(names.map((n) => [n, strToU8(n.repeat(500))])))
const view = new DataView(zip.buffer, zip.byteOffset)
let at = 0
const files = names.map((n): PackedFile => {
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true)
  const length = view.getUint32(at + 18, true)
  at = start + length
  return [n, 2500, start, length]
})

test('neighbours in the zip are read together, up to a limit', () => {
  const names = (l: PackedFile[][]) => l.map((g) => g.map(([p]) => p[0]).join(''))
  expect(names(spans([files[2], files[0], files[1]], 1e6))).toEqual(['abc'])
  expect(names(spans([files[0], files[2]], 1e6))).toEqual(['ac'])
  expect(names(spans([['a', 1, 0, 100], ['b', 1, 5000, 100]], 1e6))).toEqual(['a', 'b'])
  expect(names(spans(files, 1))).toEqual(['a', 'b', 'c'])
  expect(spans([], 1)).toEqual([])
})

test('files are unpacked from a part of the zip', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (_: string, o: { headers: { Range: string } }) => {
    asked.push(o.headers.Range)
    const [a, b] = o.headers.Range.slice(6).split('-').map(Number)
    return new Response(zip.slice(a, b + 1) as BodyInit, { status: 206 })
  })
  const got = await readPacked('x', files.slice(1))
  expect(await Promise.all(got.map(async (f) => [f.path, await f.blob.text()]))).toEqual([['b.wav', 'b.wav'.repeat(500)], ['c.wav', 'c.wav'.repeat(500)]])
  expect(asked).toEqual([`bytes=${files[1][2]}-${files[2][2] + files[2][3] - 1}`])
  // A server that ignores the range would send the whole zip.
  vi.stubGlobal('fetch', async () => new Response('all', { status: 200 }))
  await expect(readPacked('x', files)).rejects.toBeInstanceOf(HttpError)
})

test('every listed voice pins its zip and places all of its samples', () => {
  const voices = JSON.parse(readFileSync('public/voices/index.json', 'utf8')) as { zip: string; files: VoiceFile[] }[]
  for (const v of voices) {
    expect(v.zip).toMatch(/\/resolve\/[0-9a-f]{40}\//)
    for (const f of v.files) expect([f[0], isPacked(f)]).toEqual([f[0], /\.wav$/i.test(f[0])])
  }
})
