import { tr } from '../../i18n'
import { useState } from 'react'
import { withDefaults } from '../../core/defaults'
import { midiToNotes, type MidiSong } from '../../core/midi'
import { toneName } from '../../core/pitch'
import { emptyProject } from '../../core/ust'
import { defaults } from '../../state/defaults'
import { options } from '../../state/options'
import { openProject, set } from '../../state/store'
import { Buttons, Field } from '../widgets'
import { closeTop } from './common'

export function MidiDialog({ song, name }: { song: MidiSong; name: string }) {
  const [at, setAt] = useState(0)
  const [lyric, setLyric] = useState(options().lyric)
  return (
    <>
      <p>{tr`選擇要匯入的音軌。UTAU 是單音，和弦只會留下最高音。`}</p>
      <div className="sunken-panel" style={{ height: 140 }}>
        <table className="interactive" style={{ width: '100%' }}>
          <thead><tr><th>{tr`音軌`}</th><th>{tr`音符`}</th><th>{tr`音域`}</th><th>{tr`歌詞`}</th></tr></thead>
          <tbody>
            {song.tracks.map((t, i) => {
              const tones = t.notes.map((n) => n.tone)
              const range = [tones.reduce((a, b) => Math.min(a, b)), tones.reduce((a, b) => Math.max(a, b))]
              return (
                <tr key={i} className={i === at ? 'highlighted' : ''} onClick={() => setAt(i)}>
                  <td>{t.name || `Track ${i + 1}`}</td><td>{t.notes.length}</td><td>{range.map(toneName).join(' – ')}</td><td>{t.notes.some((n) => n.lyric) ? tr`有` : tr`無`}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Field label={tr`沒有歌詞時填入`}><input type="text" value={lyric} onChange={(e) => setLyric(e.target.value)} style={{ width: 60 }} /></Field>
      <Buttons>
        <button
          className="default"
          onClick={() => {
            const { notes, tempo } = midiToNotes(song, song.tracks[at], lyric || options().lyric)
            openProject({ ...emptyProject(), name, tempo, notes: notes.map((n) => withDefaults(n, defaults())) })
            set({ dirty: true })
            closeTop()
          }}
        >{tr`匯入`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
