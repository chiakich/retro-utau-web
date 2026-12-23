import { tr } from '../i18n'
import { unzip } from 'fflate'
import { fixZipName } from '../core/encoding'
import { HttpError, isPacked, readPacked, spans, type VoiceFile } from '../core/remote'
import { findRoot, isBankFile, Voicebank, type BankFile } from '../core/voicebank'
import { bankPaths, listBanks, loadBankFiles, saveBank, saveBankFile, type BankMeta } from '../state/storage'
import { isRest } from '../core/types'
import { get, setBank, setStatus } from '../state/store'

export function pickFiles(accept: string, folder = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (folder) input.webkitdirectory = true
    else input.accept = accept
    input.onchange = () => resolve([...(input.files ?? [])])
    input.oncancel = () => resolve([])
    input.click()
  })
}

/** With a handle where the browser has them, so that saving goes back into the same file. */
export async function pickUst(): Promise<{ file: File; handle?: FileSystemFileHandle } | undefined> {
  const picker = (window as unknown as { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker
  if (picker) {
    try {
      const [handle] = await picker({ types: [{ description: 'UST', accept: { 'application/octet-stream': ['.ust'] } }] })
      return { file: await handle.getFile(), handle }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return undefined
    }
  }
  const [file] = await pickFiles('.ust')
  return file && { file }
}

export interface SaveTarget {
  name: string
  write: (data: Blob) => Promise<void>
  handle?: FileSystemFileHandle
}

const writeHandle = (handle: FileSystemFileHandle) => async (data: Blob) => {
  const w = await handle.createWritable()
  await w.write(data)
  await w.close()
}

export const targetFor = (handle: FileSystemFileHandle): SaveTarget => ({ name: handle.name, handle, write: writeHandle(handle) })

/** Asks before the work starts: the picker needs a fresh click. Falls back to a plain download. */
export async function pickSave(name: string, description: string, mime: string, ext: string): Promise<SaveTarget | undefined> {
  const picker = (window as unknown as { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> }).showSaveFilePicker
  if (picker) {
    try {
      return targetFor(await picker({ suggestedName: name, types: [{ description, accept: { [mime]: [ext] } }] }))
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return undefined
    }
  }
  return {
    name,
    write: async (data) => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(data)
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    },
  }
}

async function readZip(f: File): Promise<BankFile[]> {
  const data = new Uint8Array(await f.arrayBuffer())
  return new Promise((resolve, reject) =>
    unzip(data, { filter: (e) => isBankFile(fixZipName(e.name)) }, (err, out) =>
      err ? reject(err) : resolve(Object.entries(out).map(([name, b]) => ({ path: fixZipName(name).replace(/\\/g, '/'), blob: new Blob([b as BlobPart]) }))),
    ),
  )
}

export async function installBank(files: BankFile[], fallbackName: string): Promise<Voicebank> {
  const wanted = files.filter((f) => isBankFile(f.path))
  const root = findRoot(wanted.map((f) => f.path))
  if (root === undefined || !wanted.some((f) => /\.wav$/i.test(f.path))) throw new Error(tr`裡面找不到音源（沒有 oto.ini 或 .wav 檔）。`)
  const prefix = root ? `${root}/` : ''
  const list = wanted.filter((f) => f.path.startsWith(prefix)).map((f) => ({ path: f.path.slice(prefix.length), blob: f.blob! }))
  const id = crypto.randomUUID()
  const bank = await Voicebank.load(id, root.split('/').pop() || fallbackName, list)
  await saveBank({ id, name: bank.info.name, files: list.length, bytes: list.reduce((s, f) => s + f.blob.size, 0), added: Date.now() }, list)
  return bank
}

export const installZip = async (f: File) => installBank(await readZip(f), f.name.replace(/\.zip$/i, ''))

export const installFolder = (files: File[]) =>
  installBank(files.map((f) => ({ path: f.webkitRelativePath || f.name, blob: f })), files[0]?.webkitRelativePath.split('/')[0] ?? tr`音源`)

interface BuiltinVoice {
  slug: string
  name: string
  version: string
  /** Holds the samples; the other files are on this site. */
  zip: string
  files: VoiceFile[]
}

const VOICES = `${import.meta.env.BASE_URL}voices`
let builtins: Promise<BuiltinVoice[]> | undefined

function builtinVoices(): Promise<BuiltinVoice[]> {
  builtins ??= fetch(`${VOICES}/index.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`voices/index.json: HTTP ${r.status}`))))
  // Offline or not shipped: try again next time, and work with installed banks meanwhile.
  return builtins.catch(() => { builtins = undefined; return [] })
}

const builtinId = (v: BuiltinVoice) => `builtin:${v.slug}@${v.version}`
export const isBuiltin = (id: string) => id.startsWith('builtin:')

export async function allBanks(): Promise<BankMeta[]> {
  const shipped = (await builtinVoices()).map(async (v) => {
    const have = await bankPaths(builtinId(v))
    return {
      id: builtinId(v), name: `${v.name} v${v.version}`, files: v.files.length, bytes: v.files.reduce((s, [, n]) => s + n, 0), added: 0,
      offline: v.files.every(([p]) => have.has(p)),
    }
  })
  return [...(await Promise.all(shipped)), ...(await listBanks()).map((b) => ({ ...b, offline: true }))]
}

async function fetchVoice(voice: BuiltinVoice, files: VoiceFile[], signal?: AbortSignal): Promise<{ path: string; blob: Blob }[]> {
  const [path] = files[0]
  try {
    if (files.every(isPacked)) return await readPacked(voice.zip, files, signal)
    const r = await fetch(`${VOICES}/${voice.slug}/${path.split('/').map(encodeURIComponent).join('/')}`, { signal })
    if (!r.ok) throw new HttpError(r.status)
    return [{ path, blob: await r.blob() }]
  } catch (e) {
    throw e instanceof HttpError ? new Error(tr`無法下載 ${path}（HTTP ${e.status}）`) : e
  }
}

/** Fetches the samples of a built-in voice that are not here yet. */
export async function downloadBank(id: string, signal: AbortSignal, progress: (done: number, total: number) => void) {
  const voice = (await builtinVoices()).find((v) => builtinId(v) === id)
  if (!voice) return
  const have = await bankPaths(id)
  const files = voice.files.filter(([p]) => !have.has(p))
  const total = files.length
  const queue: VoiceFile[][] = [...files.filter((f) => !isPacked(f)).map((f) => [f]), ...spans(files.filter(isPacked), 3e6)]
  let done = 0
  const work = async () => {
    for (let group = queue.shift(); group; group = queue.shift()) {
      for (const f of await fetchVoice(voice, group, signal)) {
        await saveBankFile(id, f)
        progress(++done, total)
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, work))
  void navigator.storage?.persist?.()
}

let pending = 0
let fetched = 0

/** Downloads one file of a built-in voice and keeps it in IndexedDB. */
async function download(id: string, voice: BuiltinVoice, file: VoiceFile): Promise<Blob> {
  const [path] = file
  if (!pending) fetched = 0
  pending++
  const report = () => {
    if (/\.wav$/i.test(path) && !get().playing) setStatus(pending ? tr`下載取樣中… ${fetched}/${fetched + pending}` : tr`就緒`)
  }
  report()
  try {
    const [{ blob }] = await fetchVoice(voice, [file])
    fetched++
    void saveBankFile(id, { path, blob }).catch(() => {})
    return blob
  } finally {
    pending--
    report()
  }
}

export async function useBank(id: string, name: string) {
  setStatus(tr`讀取音源 ${name}…`)
  const stored = await loadBankFiles(id)
  const voice = isBuiltin(id) ? (await builtinVoices()).find((v) => builtinId(v) === id) : undefined
  // What is stored wins: earlier downloads, pitch tables, and an oto.ini edited here.
  const have = new Set(stored.map((f) => f.path))
  const remote = (voice?.files ?? []).filter(([p]) => !have.has(p)).map((f): BankFile => ({ path: f[0], load: () => download(id, voice!, f) }))
  const files = [...stored, ...remote]
  if (!files.length) throw new Error(tr`這個音源的檔案已經不在瀏覽器裡了，請重新安裝。`)
  const bank = await Voicebank.load(id, name, files)
  setBank(bank)
  const sung = get().project.notes.filter((n) => !isRest(n))
  const plain = bank.otos.some((o) => o.alias === 'a か') && sung.length > 0 && sung.every((n) => !bank.find(n.lyric, n.tone))
  setStatus(tr`音源：${bank.info.name}（${bank.otos.length} 個原音）${plain ? tr`，歌詞要先「工具→外掛→轉成連續音」` : ''}`)
  return bank
}

/** Reads dropped folders too, which `dataTransfer.files` cannot. */
export async function readDrop(dt: DataTransfer): Promise<BankFile[]> {
  const out: BankFile[] = []
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no))
      out.push({ path: entry.fullPath.replace(/^\//, ''), blob: file })
      return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
      if (!batch.length) return
      for (const e of batch) await walk(e)
    }
  }
  // The items are gone after the first await, so everything is taken out of them now.
  const items = [...dt.items].map((i) => [i.webkitGetAsEntry(), i.getAsFile()] as const)
  for (const [entry, file] of items) {
    if (entry?.isDirectory) await walk(entry)
    else if (file) out.push({ path: file.name, blob: file })
  }
  return out
}
