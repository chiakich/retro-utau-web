import { newId, type Note, type Project } from './types'
import { emptyProject } from './ust'
import { parseToneName } from './pitch'

// "Sakura Sakura", traditional (public domain): lyric, tone, beats.
const SAKURA = `さ A4 1 く A4 1 ら B4 2 さ A4 1 く A4 1 ら B4 2
や A4 1 よ B4 1 い C5 1 の B4 1 そ A4 1 ら B4 .5 あ A4 .5 わ F4 2
み E4 1 わ C4 1 た E4 1 す F4 1 か E4 1 ぎ E4 .5 い C4 .5 り B3 2
か A4 1 す B4 1 み C5 1 か B4 1 く A4 1 も B4 .5 お A4 .5 か F4 2
に E4 1 お C4 1 い E4 1 ぞ F4 1 い E4 1 ず E4 .5 う C4 .5 る B3 2
い A4 1 ざ A4 1 や B4 2 い A4 1 ざ A4 1 や B4 2
み E4 1 に F4 1 ゆ B4 .5 う A4 .5 か F4 1 ん E4 3`

export function demoProject(): Project {
  const f = SAKURA.split(/\s+/)
  const notes: Note[] = [{ id: newId(), length: 480, lyric: 'R', tone: 60 }]
  for (let i = 0; i < f.length; i += 3) {
    const length = Number(f[i + 2]) * 480
    const note: Note = {
      id: newId(), lyric: f[i], tone: parseToneName(f[i + 1])!, length, modulation: 0,
      pitch: { x: -40, y: 0, segs: [{ w: 80, y: 0, m: '' }] },
    }
    if (length >= 960) note.vibrato = { length: 60, cycle: 190, depth: 30, fadeIn: 25, fadeOut: 15, phase: 0, height: 0 }
    notes.push(note)
  }
  return { ...emptyProject(), name: 'さくらさくら', tempo: 100, notes }
}
