// Lists a UTAU voicebank zip on Hugging Face in public/voices/index.json, with the place of each sample in it.
// The samples stay there; only the small files are unpacked into public/voices/<slug>.
// Usage: node scripts/add-voice.mjs <user/repo> <file.zip> <slug>
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const [repo, name, slug] = process.argv.slice(2)
if (!repo || !name || !/^[a-z0-9-]+$/.test(slug ?? '')) throw new Error('usage: node scripts/add-voice.mjs <user/repo> <file.zip> <slug>')

const get = async (url) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  return r
}
// A fixed revision, as the places below are wrong for any other zip.
const { sha } = await (await get(`https://huggingface.co/api/models/${repo}`)).json()
const zip = `https://huggingface.co/${repo}/resolve/${sha}/${name}`
const data = Buffer.from(await (await get(zip)).arrayBuffer())

const entries = []
const end = data.lastIndexOf('PK\x05\x06', undefined, 'latin1')
for (let i = 0, at = data.readUInt32LE(end + 16); i < data.readUInt16LE(end + 10); i++) {
  const [method, length, size] = [data.readUInt16LE(at + 10), data.readUInt32LE(at + 20), data.readUInt32LE(at + 24)]
  const [n, extra, comment, head] = [data.readUInt16LE(at + 28), data.readUInt16LE(at + 30), data.readUInt16LE(at + 32), data.readUInt32LE(at + 42)]
  const path = data.toString('utf8', at + 46, at + 46 + n)
  if (method === 8) entries.push({ path, size, start: head + 30 + data.readUInt16LE(head + 26) + data.readUInt16LE(head + 28), length })
  else if (!path.endsWith('/')) console.warn(`skipped, not deflated: ${path}`)
  at += 46 + n + extra + comment
}

const SMALL = /^(oto\.ini|prefix\.map|character\.txt|readme\w*\.txt|terms\.txt|icon\.bmp)$/i
const root = dirname(entries.find((e) => e.path.endsWith('/character.txt')).path)
const out = join('public/voices', slug)
rmSync(out, { recursive: true, force: true })

const list = []
let info = {}
for (const { path, size, start, length } of entries) {
  if (!path.startsWith(`${root}/`) || path.includes('..')) continue
  const rel = path.slice(root.length + 1)
  if (/\.wav$/i.test(rel)) list.push([rel, size, start, length])
  else if (SMALL.test(rel)) {
    const body = inflateRawSync(data.subarray(start, start + length))
    mkdirSync(dirname(join(out, rel)), { recursive: true })
    writeFileSync(join(out, rel), body)
    list.push([rel, size])
    if (rel === 'character.txt') info = Object.fromEntries(new TextDecoder().decode(body).split(/\r?\n/).filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)))
  }
}

const index = 'public/voices/index.json'
const voices = existsSync(index) ? JSON.parse(readFileSync(index, 'utf8')).filter((v) => v.slug !== slug) : []
voices.push({ slug, name: info.name, version: info.version, zip, files: list.sort(([a], [b]) => (a < b ? -1 : 1)) })
voices.sort((a, b) => (a.slug < b.slug ? -1 : 1))
writeFileSync(index, JSON.stringify(voices))
console.log(`${slug}: ${info.name} ${info.version}, ${list.length} files, ${(list.reduce((s, [, n]) => s + n, 0) / 1e6).toFixed(1)} MB`)
