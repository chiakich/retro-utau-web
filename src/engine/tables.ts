import { frqNameOf, type BankFile, type Voicebank } from '../core/voicebank'

export interface TableJob {
  analyse: (wav: Uint8Array, signal: AbortSignal) => Promise<Uint8Array | undefined>
  save: (f: BankFile) => Promise<unknown>
  width: number
  signal: AbortSignal
  progress?: (done: number, path: string) => void
}

/** Makes pitch tables for many samples; the ones that cannot be analysed are returned, and other errors stop the work. */
export async function makeTables(bank: Voicebank, paths: string[], { analyse, save, width, signal, progress }: TableJob): Promise<string[]> {
  const queue = [...paths]
  const failed: string[] = []
  let done = 0
  const stop = new AbortController()
  const halt = () => stop.abort()
  signal.addEventListener('abort', halt, { once: true })
  if (signal.aborted) halt()
  // A download cannot be cancelled, so stopping must not wait for one.
  const halted = new Promise<never>((_, no) => stop.signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')), { once: true }))
  halted.catch(() => {})
  // Samples are read one per worker, so that a large voicebank is never in memory as a whole.
  const work = async () => {
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      stop.signal.throwIfAborted()
      const wav = new Uint8Array(await (await Promise.race([bank.read(path), halted]))!.arrayBuffer())
      const frq = await analyse(wav, stop.signal).catch(() => undefined)
      stop.signal.throwIfAborted()
      if (frq) {
        const name = frqNameOf(path)
        const f = { path: bank.file(name)?.path ?? name, blob: new Blob([frq as BlobPart]) }
        await save(f)
        bank.setFile(f.path, f.blob)
      } else failed.push(path)
      progress?.(++done, path)
    }
  }
  const errors: unknown[] = []
  // Everything has settled before this returns; a late report would make the work look unfinished.
  await Promise.all(Array.from({ length: Math.min(width, paths.length) }, () => work().catch((e) => { errors.push(e); halt() })))
  signal.removeEventListener('abort', halt)
  if (errors.length) throw errors[0]
  return failed
}
