import { tr } from '../i18n'
import type { Part } from '../core/phase'
import { mix, planJobs, type Rendered, type ResampleJob } from '../core/render'
import { toneName } from '../core/pitch'
import type { Oto, Project } from '../core/types'
import { frqNameOf, join, type Voicebank } from '../core/voicebank'
import { decodeWav16, parseFrq, wavFrames } from '../core/wav'
import { options } from '../state/options'
import { saveBankFile } from '../state/storage'
import { runResampler } from './pool'

const cache = new Map<string, Float32Array>()
let cacheSize = 0

function remember(key: string, x: Float32Array) {
  cache.set(key, x)
  cacheSize += x.byteLength
  for (const [k, v] of cache) {
    if (cacheSize <= options().cacheMB * 1024 * 1024) break
    cache.delete(k)
    cacheSize -= v.byteLength
  }
}

export const cacheBytes = () => cacheSize

export function clearRenderCache() {
  cache.clear()
  cacheSize = 0
}

// Two notes on one sample must not analyse its pitch twice at the same time.
const analysing = new Map<string, Promise<unknown>>()

async function renderJob(bank: Voicebank, job: ResampleJob, signal: AbortSignal): Promise<{ samples: Float32Array; info: NoteInfo }> {
  const { oto } = job.phone
  const path = join(oto.dir, oto.file)
  const key = [bank.id, path, ...job.args].join('\0')
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return { samples: hit, info: { cached: true, sourceHz: 0, sourceSamples: 0 } }
  }
  if (!bank.file(path)) throw new Error(tr`找不到 ${path}`)
  const lockKey = `${bank.id}\0${path}`
  await analysing.get(lockKey)?.catch(() => {})
  const read = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
  const frqPath = frqNameOf(path)
  let sourceHz = 0
  let sourceSamples = 0
  const run = async () => {
    const wav = await read((await bank.read(path))!)
    sourceSamples = wavFrames(wav)
    const frqBlob = await bank.read(frqPath)
    const frq = frqBlob && (await read(frqBlob))
    const r = await runResampler({ wav, frq, args: job.args }, signal)
    const table = r.frq ?? frq
    sourceHz = (table && parseFrq(table)?.avg) ?? 0
    if (r.frq) {
      const blob = new Blob([r.frq as BlobPart])
      bank.setFile(frqPath, blob)
      void saveBankFile(bank.id, { path: frqPath, blob }).catch(() => {})
    }
    return decodeWav16(r.wav)
  }
  let work: Promise<Float32Array>
  if (bank.file(frqPath)) work = run()
  else {
    work = run()
    analysing.set(lockKey, work)
    const done = () => analysing.get(lockKey) === work && analysing.delete(lockKey)
    work.then(done, done)
  }
  const samples = await work
  remember(key, samples)
  return { samples, info: { cached: false, sourceHz, sourceSamples } }
}

/** Finds the pitch of a sample anew; the G flag makes the resampler ignore an old table. */
export async function analysePitch(wav: Uint8Array, signal?: AbortSignal): Promise<Uint8Array> {
  return (await runResampler({ wav, args: ['C4', '100', 'G', '0', '50', '0', '0', '100', '0', '!120', 'AA'] }, signal)).frq!
}

/** Sings one sample on a flat pitch, so that faults in its table can be heard. */
export async function tryPitch(wav: Uint8Array, frq: Uint8Array, oto: Oto, tone: number): Promise<Float32Array<ArrayBuffer>> {
  const args = [toneName(tone), '100', '', String(oto.offset), '1200', String(oto.consonant), String(oto.cutoff), '100', '0', '!120', 'AA']
  return decodeWav16((await runResampler({ wav, frq, args })).wav)
}

export interface NoteInfo {
  cached: boolean
  /** Average of the sample's pitch table. */
  sourceHz: number
  sourceSamples: number
  error?: string
}

export interface RenderEvents {
  signal: AbortSignal
  /** Notes finish in any order. */
  onNote?: (job: ResampleJob, info: NoteInfo) => void
}

export async function renderParts(project: Project, bank: Voicebank, from: number, to: number, ev: RenderEvents): Promise<(Part | undefined)[]> {
  const jobs = planJobs(project, bank, from, to)
  return Promise.all(
    jobs.map(async (job): Promise<Part | undefined> => {
      try {
        const { samples, info } = await renderJob(bank, job, ev.signal)
        ev.onNote?.(job, info)
        return { phone: job.phone, samples }
      } catch (e) {
        if (ev.signal.aborted) throw e
        // One broken sample must not silence the whole song.
        ev.onNote?.(job, { cached: false, sourceHz: 0, sourceSamples: 0, error: e instanceof Error ? e.message : String(e) })
        return undefined
      }
    }),
  )
}

export const renderRange = async (...args: Parameters<typeof renderParts>): Promise<Rendered> => mix((await renderParts(...args)).filter((p) => p !== undefined))
