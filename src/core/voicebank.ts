import { decodeText, encodeSjis } from './encoding'
import { parseToneName, toneName } from './pitch'
import type { Oto } from './types'

export interface BankFile {
  path: string
  blob?: Blob
  /** Fetches the content of a file that is not here yet. */
  load?: () => Promise<Blob>
}

export interface BankInfo {
  name: string
  author?: string
  web?: string
  image?: string
  sample?: string
  version?: string
}

const norm = (p: string) => p.normalize('NFC').replace(/\\/g, '/').toLowerCase()
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
export const join = (dir: string, file: string) => (dir ? `${dir}/${file}` : file)
export const frqNameOf = (wav: string) => wav.replace(/\.([^.]*)$/, '_$1.frq')

const WANTED = /\.(wav|frq|ini|txt|map|bmp|png|jpe?g|gif)$/i
export const isBankFile = (path: string) =>
  WANTED.test(path) && !/(^|\/)(__MACOSX|\.git)\//.test(path) && !baseOf(path).startsWith('.')

export function parseOto(text: string, dir: string): Oto[] {
  const out: Oto[] = []
  for (const line of text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/)) {
    const wavEq = line.search(/\.wav=/i)
    const eq = wavEq >= 0 ? wavEq + 4 : line.indexOf('=')
    if (eq <= 0) continue
    const file = line.slice(0, eq).trim()
    const f = line.slice(eq + 1).split(',')
    const n = (i: number) => Number.parseFloat(f[i]) || 0
    out.push({
      dir, file, alias: f[0]?.trim() ?? '',
      offset: n(1), consonant: n(2), cutoff: n(3), preutter: n(4), overlap: n(5),
    })
  }
  return out
}

export function formatOto(list: Oto[]): string {
  const f = (v: number) => String(Math.round(v * 1000) / 1000)
  return list
    .map((o) => `${o.file}=${o.alias},${[o.offset, o.consonant, o.cutoff, o.preutter, o.overlap].map(f).join(',')}`)
    .join('\r\n')
    .concat('\r\n')
}

export function parsePrefixMap(text: string): Map<number, { prefix: string; suffix: string }> {
  const map = new Map<number, { prefix: string; suffix: string }>()
  for (const line of text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/)) {
    const [tone, prefix = '', suffix = ''] = line.split('\t')
    const t = parseToneName(tone ?? '')
    if (t !== undefined) map.set(t, { prefix, suffix })
  }
  return map
}

export type Affix = { prefix: string; suffix: string }

/** Every key from B7 down to C1, as UTAU writes it. */
export function formatPrefixMap(map: Map<number, Affix>): string {
  let s = ''
  for (let t = 107; t >= 24; t--) s += `${toneName(t)}\t${map.get(t)?.prefix ?? ''}\t${map.get(t)?.suffix ?? ''}\r\n`
  return s
}

/** Finds the folder that holds the voicebank inside a zip or a picked folder. */
export function findRoot(paths: string[]): string | undefined {
  const depth = (p: string) => p.split('/').length
  const pick = (test: (name: string) => boolean) =>
    paths.filter((p) => test(baseOf(p).toLowerCase())).sort((a, b) => depth(a) - depth(b))[0]
  const hit = pick((n) => n === 'character.txt') ?? pick((n) => n === 'oto.ini') ?? pick((n) => n.endsWith('.wav'))
  return hit === undefined ? undefined : dirOf(hit)
}

export class Voicebank {
  readonly id: string
  info: BankInfo
  readme = ''
  image?: Blob
  otos: Oto[] = []
  prefixMap = new Map<number, { prefix: string; suffix: string }>()
  private files = new Map<string, BankFile>()
  private byAlias = new Map<string, Oto>()
  private loading = new Map<string, Promise<Blob>>()

  private constructor(id: string, name: string) {
    this.id = id
    this.info = { name }
  }

  static async load(id: string, fallbackName: string, files: BankFile[]): Promise<Voicebank> {
    const bank = new Voicebank(id, fallbackName)
    for (const f of files) bank.files.set(norm(f.path), f)
    const text = async (path: string) => {
      const b = await bank.read(path)
      return b && decodeText(new Uint8Array(await b.arrayBuffer()))
    }
    for (const line of ((await text('character.txt')) ?? '').split(/\r?\n/)) {
      const m = /^\s*(name|author|web|image|sample|version)\s*[=:]\s*(.+?)\s*$/i.exec(line)
      if (m) bank.info[m[1].toLowerCase() as keyof BankInfo] = m[2]
    }
    bank.readme = (await text('readme_zh.txt')) ?? (await text('readme.txt')) ?? ''
    if (bank.info.image) bank.image = await bank.read(bank.info.image).catch(() => undefined)
    bank.prefixMap = parsePrefixMap((await text('prefix.map')) ?? '')
    const otoFiles = files.filter((f) => norm(baseOf(f.path)) === 'oto.ini').sort((a, b) => a.path.length - b.path.length)
    for (const f of otoFiles) bank.otos.push(...parseOto((await text(f.path)) ?? '', dirOf(f.path)))
    // Samples without an oto entry can still be sung by file name.
    const listed = new Set(bank.otos.map((o) => norm(join(o.dir, o.file))))
    for (const f of files) {
      if (!/\.wav$/i.test(f.path) || listed.has(norm(f.path))) continue
      bank.otos.push({ dir: dirOf(f.path), file: baseOf(f.path), alias: '', offset: 0, consonant: 0, cutoff: 0, preutter: 0, overlap: 0 })
    }
    bank.reindex()
    return bank
  }

  reindex() {
    this.byAlias.clear()
    const add = (key: string, o: Oto) => {
      const k = key.normalize('NFC')
      if (k && !this.byAlias.has(k)) this.byAlias.set(k, o)
    }
    for (const o of this.otos) add(o.alias, o)
    for (const o of this.otos) add(o.file.replace(/\.wav$/i, ''), o)
  }

  file(path: string) {
    return this.files.get(norm(path))
  }

  /** Content of a file, loaded on first use; undefined when the bank has no such file. */
  async read(path: string): Promise<Blob | undefined> {
    const f = this.file(path)
    if (!f || f.blob) return f?.blob
    const key = norm(path)
    let work = this.loading.get(key)
    if (!work) {
      work = f.load!()
      this.loading.set(key, work)
      const done = () => this.loading.delete(key)
      work.then((blob) => { f.blob = blob; done() }, done)
    }
    return work
  }

  setFile(path: string, blob: Blob) {
    this.files.set(norm(path), { path, blob })
  }

  samples(): string[] {
    return [...this.files.values()].map((f) => f.path).filter((p) => /\.wav$/i.test(p)).sort()
  }

  wavOf(o: Oto) {
    return this.file(join(o.dir, o.file))
  }

  has(alias: string) {
    return this.byAlias.has(alias.normalize('NFC'))
  }

  /** prefix.map is tried first; a leading `?` skips it, as in UTAU. */
  find(lyric: string, tone: number): Oto | undefined {
    const l = lyric.trim().normalize('NFC')
    if (l.startsWith('?')) return this.byAlias.get(l.slice(1))
    const pm = this.prefixMap.get(tone)
    return (pm && this.byAlias.get((pm.prefix + l + pm.suffix).normalize('NFC'))) ?? this.byAlias.get(l)
  }

  prefixMapFile(): { path: string; blob: Blob } {
    const text = formatPrefixMap(this.prefixMap)
    return { path: 'prefix.map', blob: new Blob([encodeSjis(text) ?? new TextEncoder().encode(text)]) }
  }

  /** One oto.ini per folder that has entries. */
  otoFiles(): { path: string; blob: Blob }[] {
    const dirs = new Map<string, Oto[]>()
    for (const o of this.otos) dirs.set(o.dir, [...(dirs.get(o.dir) ?? []), o])
    return [...dirs].map(([dir, list]) => {
      const text = formatOto(list)
      return { path: join(dir, 'oto.ini'), blob: new Blob([encodeSjis(text) ?? new TextEncoder().encode(text)]) }
    })
  }
}
