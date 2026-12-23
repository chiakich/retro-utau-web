let db: Promise<IDBDatabase> | undefined

/** A database of its own, so the voicebank one needs no upgrade. */
const open = () =>
  (db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('retro-utau-app', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  }))

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const t = (await open()).transaction('kv', mode)
  const req = fn(t.objectStore('kv'))
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(req.result)
    t.onerror = t.onabort = () => reject(t.error ?? new Error('IndexedDB error'))
  })
}

export const kvGet = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key))
export const kvSet = (key: string, value: unknown) => run('readwrite', (s) => s.put(value, key))
export const kvDelete = (key: string) => run('readwrite', (s) => s.delete(key))
