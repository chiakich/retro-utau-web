import type { BankFile } from '../core/voicebank'

export interface BankMeta {
  id: string
  name: string
  files: number
  bytes: number
  added: number
  /** Every sample is in this browser. */
  offline?: boolean
}

let db: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('retro-utau', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('banks', { keyPath: 'id' })
      r.result.createObjectStore('files')
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }))
}

async function tx<T>(mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const t = (await open()).transaction(['banks', 'files'], mode)
  const req = fn(t)
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(req ? req.result : (undefined as T))
    t.onerror = t.onabort = () => reject(t.error ?? new Error('IndexedDB error'))
  })
}

const range = (id: string) => IDBKeyRange.bound([id], [id, []])

export const listBanks = () => tx<BankMeta[]>('readonly', (t) => t.objectStore('banks').getAll())

type Stored = BankFile | { path: string; bytes?: ArrayBuffer }

let blobs: Promise<boolean> | undefined

/** Safari cannot store blobs in a private window, and one failed try blocks the database, so a spare one is used. */
const canStoreBlobs = () =>
  (blobs ??= new Promise<boolean>((resolve) => {
    const r = indexedDB.open('retro-utau-probe', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('s')
    r.onerror = () => resolve(false)
    r.onsuccess = () => {
      const t = r.result.transaction('s', 'readwrite')
      t.objectStore('s').put(new Blob(['x']), 0)
      const done = (ok: boolean) => {
        r.result.close()
        indexedDB.deleteDatabase('retro-utau-probe')
        resolve(ok)
      }
      t.oncomplete = () => done(true)
      t.onabort = () => done(false)
    }
  }))

async function put(id: string, files: BankFile[], meta?: BankMeta) {
  const list: Stored[] = (await canStoreBlobs()) ? files : await Promise.all(files.map(async (f) => ({ path: f.path, bytes: await f.blob?.arrayBuffer() })))
  await tx('readwrite', (t) => {
    if (meta) t.objectStore('banks').put(meta)
    for (const f of list) t.objectStore('files').put(f, [id, f.path])
  })
}

export async function saveBank(meta: BankMeta, files: BankFile[]) {
  await put(meta.id, files, meta)
  // Keeps the browser from evicting the voicebank under storage pressure.
  void navigator.storage?.persist?.()
}

export async function loadBankFiles(id: string): Promise<BankFile[]> {
  const list = await tx<Stored[]>('readonly', (t) => t.objectStore('files').getAll(range(id)))
  return list.map((f) => ('bytes' in f && f.bytes ? { path: f.path, blob: new Blob([f.bytes]) } : f))
}

/** Paths kept for a bank, without reading the files. */
export const bankPaths = async (id: string) => new Set((await tx<IDBValidKey[]>('readonly', (t) => t.objectStore('files').getAllKeys(range(id)))).map((k) => (k as string[])[1]))

export const saveBankFile = (id: string, f: BankFile) => put(id, [f])

export const deleteBank = (id: string) =>
  tx('readwrite', (t) => {
    t.objectStore('banks').delete(id)
    t.objectStore('files').delete(range(id))
  })
