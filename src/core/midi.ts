import { tr } from '../i18n'
import { decodeText } from './encoding'
import { newId, type Note } from './types'

export interface MidiTrack {
  name: string
  notes: { at: number; end: number; tone: number; lyric?: string }[]
}

export interface MidiSong {
  tempos: { at: number; bpm: number }[]
  tracks: MidiTrack[]
}

/** All ticks are scaled to 480 per beat. */
export function parseMidi(b: Uint8Array): MidiSong {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const tag = (o: number) => String.fromCharCode(...b.subarray(o, o + 4))
  if (b.length < 14 || tag(0) !== 'MThd') throw new Error(tr`這不是標準 MIDI 檔案。`)
  const division = v.getUint16(12)
  if (division & 0x8000) throw new Error(tr`不支援 SMPTE 時間格式的 MIDI。`)
  const scale = (t: number) => Math.round((t * 480) / division)
  const song: MidiSong = { tempos: [], tracks: [] }
  let p = 8 + v.getUint32(4)
  while (p + 8 <= b.length) {
    const end = Math.min(b.length, p + 8 + v.getUint32(p + 4))
    if (tag(p) !== 'MTrk') {
      p = end
      continue
    }
    let o = p + 8
    p = end
    const varLen = () => {
      let r = 0
      while (o < end) {
        const c = b[o++]
        r = r * 128 + (c & 0x7f)
        if (c < 0x80) break
      }
      return r
    }
    // Format 0 keeps every channel in one chunk.
    const channels = new Map<number, MidiTrack>()
    const open = new Map<number, MidiTrack['notes'][number]>()
    const lyrics = new Map<number, string>()
    let name = ''
    let tick = 0
    let status = 0
    while (o < end) {
      tick += varLen()
      if (b[o] >= 0x80) status = b[o++]
      if (status === 0xff) {
        const type = b[o++]
        const len = varLen()
        const data = b.subarray(o, o + len)
        o += len
        if (type === 0x51 && len === 3) song.tempos.push({ at: scale(tick), bpm: 60000000 / ((data[0] << 16) | (data[1] << 8) | data[2]) })
        else if (type === 0x03) name = decodeText(data)
        else if (type === 0x05) lyrics.set(scale(tick), decodeText(data).trim())
        else if (type === 0x2f) break
        continue
      }
      if (status === 0xf0 || status === 0xf7) {
        const len = varLen()
        o += len
        continue
      }
      const kind = status & 0xf0
      const ch = status & 0x0f
      const d1 = b[o++]
      const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : b[o++]
      if (kind !== 0x90 && kind !== 0x80) continue
      const key = (ch << 7) | d1
      const started = open.get(key)
      if (started) {
        started.end = scale(tick)
        open.delete(key)
      }
      if (kind === 0x90 && d2 > 0) {
        const track = channels.get(ch) ?? { name: '', notes: [] }
        channels.set(ch, track)
        const n = { at: scale(tick), end: scale(tick), tone: d1 }
        track.notes.push(n)
        open.set(key, n)
      }
    }
    for (const [ch, t] of channels) {
      for (const n of t.notes) n.lyric = lyrics.get(n.at)
      t.name = channels.size > 1 ? `${name || 'Track'} (ch ${ch + 1})` : name
      t.notes = t.notes.filter((n) => n.end > n.at)
      if (t.notes.length) song.tracks.push(t)
    }
  }
  song.tempos.sort((x, y) => x.at - y.at)
  return song
}

/** UTAU sings one voice: a new note cuts the one before it, and of a chord the top note stays. */
export function midiToNotes(song: MidiSong, track: MidiTrack, defaultLyric = 'あ'): { notes: Note[]; tempo: number } {
  const src = [...track.notes].sort((a, b) => a.at - b.at || b.tone - a.tone)
  const line = src.filter((n, i) => i === 0 || n.at !== src[i - 1].at)
  const notes: Note[] = []
  let at = 0
  line.forEach((n, i) => {
    if (n.at > at) notes.push({ id: newId(), length: n.at - at, lyric: 'R', tone: 60 })
    const end = Math.min(n.end, line[i + 1]?.at ?? Infinity)
    notes.push({ id: newId(), length: end - n.at, lyric: n.lyric || defaultLyric, tone: n.tone })
    at = end
  })
  const round = (v: number) => Math.round(v * 100) / 100
  const tempo = round(song.tempos.filter((t) => t.at === 0).at(-1)?.bpm ?? song.tempos[0]?.bpm ?? 120)
  for (const t of song.tempos) {
    if (t.at === 0) continue
    let pos = 0
    const n = notes.find((x) => (pos += x.length) - x.length >= t.at)
    if (n) n.tempo = round(t.bpm)
  }
  return { notes, tempo }
}
