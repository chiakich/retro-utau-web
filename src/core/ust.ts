import { tr } from '../i18n'
import { decodeText, encodeSjis } from './encoding'
import { newId, type Envelope, type Mode2Pitch, type Note, type PitchShape, type Project, type Vibrato } from './types'

const num = (s: string | undefined) => {
  if (s === undefined || s.trim() === '') return undefined
  const v = Number(s.trim().replace(',', '.'))
  return Number.isFinite(v) ? v : undefined
}
const nums = (s: string) => s.split(',').map((v) => num(v) ?? 0)
const fmt = (v: number) => String(Math.round(v * 1000) / 1000)

export function parseEnvelope(s: string): Envelope | undefined {
  const f = s.split(',')
  if (f.length < 7) return undefined
  // Some tools leave out the '%' placeholder.
  const rest = (f[7]?.trim() === '%' ? f.slice(8) : f.slice(7)).map(num)
  const [p1, p2, p3, v1, v2, v3, v4] = f.slice(0, 7).map((v) => num(v) ?? 0)
  return { p1, p2, p3, v1, v2, v3, v4, p4: rest[0] ?? 0, p5: rest[1], v5: rest[1] === undefined ? undefined : (rest[2] ?? 100) }
}

export function formatEnvelope(e: Envelope): string {
  const head = [e.p1, e.p2, e.p3, e.v1, e.v2, e.v3, e.v4].map(fmt).join(',')
  if (e.p5 !== undefined) return `${head},%,${fmt(e.p4)},${fmt(e.p5)},${fmt(e.v5 ?? 100)}`
  return e.p4 ? `${head},%,${fmt(e.p4)}` : head
}

export function parseVibrato(s: string): Vibrato | undefined {
  const [length = 0, cycle = 0, depth = 0, fadeIn = 0, fadeOut = 0, phase = 0, height = 0] = nums(s)
  return length > 0 ? { length, cycle, depth, fadeIn, fadeOut, phase, height } : undefined
}

export const formatVibrato = (v: Vibrato) =>
  [v.length, v.cycle, v.depth, v.fadeIn, v.fadeOut, v.phase, v.height, 0].map(fmt).join(',')

function parseMode2(kv: Map<string, string>): Mode2Pitch | undefined {
  const pbw = kv.get('PBW')
  if (pbw === undefined || pbw.trim() === '') return undefined
  const [x = 0, y = 0] = (kv.get('PBS') ?? '0').split(/[;,]/).map((v) => num(v) ?? 0)
  const ys = nums(kv.get('PBY') ?? '')
  const ms = (kv.get('PBM') ?? '').split(',').map((m) => m.trim())
  const ws = nums(pbw)
  const segs = ws.map((w, i) => ({
    w,
    y: i === ws.length - 1 ? 0 : (ys[i] ?? 0),
    m: (['s', 'r', 'j'].includes(ms[i]) ? ms[i] : '') as PitchShape,
  }))
  return { x, y, segs }
}

const KNOWN = new Set([
  'Length', 'Lyric', 'NoteNum', 'Tempo', 'PreUtterance', 'VoiceOverlap', 'StartPoint', 'Velocity', 'Intensity',
  'Modulation', 'Moduration', 'Flags', 'Envelope', 'PBS', 'PBW', 'PBY', 'PBM', 'VBR', 'Label', 'PBType', 'PBStart',
  'PitchBend', 'Piches', 'Pitches',
])

export function noteFromEntries(entries: [string, string][]): Note {
  const kv = new Map(entries)
  const text = (k: string) => kv.get(k) || undefined
  const bend = kv.get('PitchBend') ?? kv.get('Piches') ?? kv.get('Pitches')
  const note: Note = {
    id: newId(),
    length: Math.max(1, Math.round(num(kv.get('Length')) ?? 480)),
    lyric: kv.get('Lyric') ?? 'R',
    tone: Math.round(num(kv.get('NoteNum')) ?? 60),
    tempo: num(kv.get('Tempo')),
    preutter: num(kv.get('PreUtterance')),
    overlap: num(kv.get('VoiceOverlap')),
    stp: num(kv.get('StartPoint')),
    velocity: num(kv.get('Velocity')),
    intensity: num(kv.get('Intensity')),
    modulation: num(kv.get('Modulation') ?? kv.get('Moduration')),
    flags: text('Flags'),
    envelope: kv.has('Envelope') ? parseEnvelope(kv.get('Envelope')!) : undefined,
    pitch: parseMode2(kv),
    vibrato: kv.has('VBR') ? parseVibrato(kv.get('VBR')!) : undefined,
    label: text('Label'),
    pbStart: num(kv.get('PBStart')),
    pitchBend: bend ? nums(bend) : undefined,
  }
  const extra = entries.filter(([k]) => !KNOWN.has(k) && !k.startsWith('@'))
  if (extra.length) note.extra = extra
  return clean(note)
}

/** Drops undefined keys so that notes compare and serialize the same way. */
export function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}

export function emptyProject(): Project {
  return { name: tr`新專案`, tempo: 120, flags: '', mode2: true, voiceDir: '', outFile: '', notes: [] }
}

export function parseUst(input: Uint8Array | string): Project {
  let text: string
  if (typeof input === 'string') text = input
  else {
    const head = new TextDecoder('latin1').decode(input.subarray(0, 200))
    text = decodeText(input, /charset\s*=\s*utf-?8/i.test(head) ? 'utf-8' : undefined)
  }
  const project = emptyProject()
  let section = ''
  let entries: [string, string][] = []
  let sawNote = false
  const flush = () => {
    if (/^#\d+$/.test(section)) {
      sawNote = true
      project.notes.push(noteFromEntries(entries))
    } else if (section === '#SETTING') {
      const extra: [string, string][] = []
      for (const [k, v] of entries) {
        if (k === 'Tempo') project.tempo = num(v) ?? 120
        else if (k === 'ProjectName') project.name = v
        else if (k === 'VoiceDir') project.voiceDir = v
        else if (k === 'OutFile') project.outFile = v
        else if (k === 'Flags') project.flags = v
        else if (k === 'Mode2') project.mode2 = /^true$/i.test(v)
        else if (k !== 'Tracks') extra.push([k, v])
      }
      if (!entries.some(([k]) => k === 'Mode2')) project.mode2 = false
      if (extra.length) project.extra = extra
    }
    entries = []
  }
  for (const line of text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/)) {
    const m = /^\[(#.*)\]\s*$/.exec(line)
    if (m) {
      flush()
      section = m[1]
      continue
    }
    const eq = line.indexOf('=')
    if (eq > 0) entries.push([line.slice(0, eq), line.slice(eq + 1)])
  }
  flush()
  if (!sawNote && !/\[#(SETTING|TRACKEND)\]/.test(text)) throw new Error(tr`這不是 UST 檔案。`)
  if (!(project.tempo > 0)) project.tempo = 120
  return project
}

export function noteEntries(n: Note): [string, string][] {
  const out: [string, string][] = [
    ['Length', String(n.length)],
    ['Lyric', n.lyric],
    ['NoteNum', String(n.tone)],
    ['PreUtterance', n.preutter === undefined ? '' : fmt(n.preutter)],
  ]
  const put = (k: string, v: number | string | undefined) => {
    if (v !== undefined && v !== '') out.push([k, typeof v === 'number' ? fmt(v) : v])
  }
  put('VoiceOverlap', n.overlap)
  put('Velocity', n.velocity)
  put('Intensity', n.intensity)
  put('Modulation', n.modulation)
  put('StartPoint', n.stp)
  put('Flags', n.flags)
  put('Tempo', n.tempo)
  put('Label', n.label)
  if (n.envelope) put('Envelope', formatEnvelope(n.envelope))
  if (n.pitchBend?.length) {
    put('PBType', '5')
    put('PBStart', n.pbStart ?? 0)
    put('PitchBend', n.pitchBend.map(fmt).join(','))
  }
  if (n.pitch) {
    const { x, y, segs } = n.pitch
    put('PBS', y ? `${fmt(x)};${fmt(y)}` : fmt(x))
    put('PBW', segs.map((s) => fmt(s.w)).join(','))
    if (segs.length > 1) put('PBY', segs.slice(0, -1).map((s) => fmt(s.y)).join(','))
    if (segs.some((s) => s.m)) put('PBM', segs.map((s) => s.m).join(','))
  }
  if (n.vibrato) put('VBR', formatVibrato(n.vibrato))
  return out.concat(n.extra ?? [])
}

export function serializeUst(p: Project, charset?: 'utf-8'): string {
  const lines = ['[#VERSION]', 'UST Version1.2']
  if (charset) lines.push('Charset=UTF-8')
  lines.push('[#SETTING]', `Tempo=${p.tempo.toFixed(2)}`, 'Tracks=1', `ProjectName=${p.name}`, `VoiceDir=${p.voiceDir}`, `OutFile=${p.outFile}`)
  if (p.flags) lines.push(`Flags=${p.flags}`)
  lines.push(`Mode2=${p.mode2 ? 'True' : 'False'}`)
  for (const [k, v] of p.extra ?? []) lines.push(`${k}=${v}`)
  p.notes.forEach((n, i) => {
    lines.push(`[#${String(i).padStart(4, '0')}]`)
    for (const [k, v] of noteEntries(n)) lines.push(`${k}=${v}`)
  })
  lines.push('[#TRACKEND]', '')
  return lines.join('\r\n')
}

/** Shift_JIS like the original when possible, UTF-8 with a Charset line otherwise. */
export function encodeUst(p: Project): { bytes: Uint8Array<ArrayBuffer>; encoding: 'Shift_JIS' | 'UTF-8' } {
  const sjis = encodeSjis(serializeUst(p))
  if (sjis) return { bytes: sjis, encoding: 'Shift_JIS' }
  return { bytes: new TextEncoder().encode(serializeUst(p, 'utf-8')), encoding: 'UTF-8' }
}
