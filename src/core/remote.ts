import { inflateSync } from 'fflate'

/** Path and size; samples also have the place of their deflated data in the zip. */
export type VoiceFile = [path: string, size: number, start?: number, length?: number]
export type PackedFile = Required<VoiceFile>

export const isPacked = (f: VoiceFile): f is PackedFile => f[2] !== undefined && f[3] !== undefined

/** Groups files that lie next to each other in the zip, so that many samples need few requests. */
export function spans(files: PackedFile[], limit: number): PackedFile[][] {
  const out: PackedFile[][] = []
  for (const f of [...files].sort((a, b) => a[2] - b[2])) {
    const last = out.at(-1)
    const end = last && last.at(-1)![2] + last.at(-1)![3]
    // Only the headers of the zip may lie between two of them.
    if (last && end !== undefined && f[2] - end < 1024 && f[2] + f[3] - last[0][2] <= limit) last.push(f)
    else out.push([f])
  }
  return out
}

/** Reads files that lie together in a zip on a server, without the rest of the zip. */
export async function readPacked(zip: string, files: PackedFile[], signal?: AbortSignal): Promise<{ path: string; blob: Blob }[]> {
  const from = files[0][2]
  const to = files.at(-1)![2] + files.at(-1)![3]
  // Chrome lets only one request at a time use the cached copy of an address.
  const r = await fetch(zip, { headers: { Range: `bytes=${from}-${to - 1}` }, cache: 'no-store', signal })
  if (r.status !== 206) {
    void r.body?.cancel()
    throw new HttpError(r.status)
  }
  const data = new Uint8Array(await r.arrayBuffer())
  return files.map(([path, size, start, length]) => {
    const bytes = inflateSync(data.subarray(start - from, start - from + length))
    if (bytes.length !== size) throw new Error(`${path}: ${bytes.length} / ${size}`)
    return { path, blob: new Blob([bytes as BlobPart]) }
  })
}

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}
