import { create } from 'zustand'
import { kvGet, kvSet } from './kv'

export interface Recent {
  name: string
  /** The file as it was last opened or saved, for browsers that cannot reopen files. */
  bytes: Uint8Array<ArrayBuffer>
  handle?: FileSystemFileHandle
}

const KEEP = 8
export const useRecent = create<{ list: Recent[] }>(() => ({ list: [] }))
const ready = typeof indexedDB === 'undefined' ? Promise.resolve() : kvGet<Recent[]>('recent').then((list) => list && useRecent.setState({ list }), () => {})

const same = async (a: Recent, b: Recent) => (a.handle && b.handle ? a.handle.isSameEntry(b.handle) : a.name === b.name)

export async function remember(r: Recent) {
  await ready
  const old = useRecent.getState().list
  const dup = await Promise.all(old.map((x) => same(x, r)))
  const list = [r, ...old.filter((_, i) => !dup[i])].slice(0, KEEP)
  useRecent.setState({ list })
  await kvSet('recent', list).catch(() => {})
}

export function forgetRecent() {
  useRecent.setState({ list: [] })
  void kvSet('recent', []).catch(() => {})
}

/** The file on disk if it can still be read, else the copy kept here. */
export async function reopen(r: Recent): Promise<{ file: Blob; handle?: FileSystemFileHandle }> {
  const h = r.handle as (FileSystemFileHandle & { requestPermission?: (o: object) => Promise<PermissionState> }) | undefined
  try {
    if (h && (await h.requestPermission?.({ mode: 'read' })) !== 'denied') return { file: await h.getFile(), handle: h }
  } catch {
    // Moved or deleted.
  }
  return { file: new Blob([r.bytes]) }
}
