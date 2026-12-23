import { tr } from '../../i18n'
import { useState } from 'react'
import { splitLyrics } from '../../core/lyrics'
import { isRest } from '../../core/types'
import { editNotes, get } from '../../state/store'
import { Buttons, Check } from '../widgets'
import { closeTop } from './common'

export function LyricsDialog({ ids }: { ids: number[] }) {
  const [skip, setSkip] = useState(true)
  const [notes] = useState(() => get().project.notes.filter((n) => ids.includes(n.id)))
  const targets = notes.filter((n) => !skip || !isRest(n))
  const [text, setText] = useState(() => notes.filter((n) => !isRest(n)).map((n) => n.lyric).join(' '))
  // Aliases like "a か" contain a space, so one line per note is accepted too.
  const words = text.includes('\n') ? text.split('\n').map((s) => s.trim()).filter(Boolean) : splitLyrics(text)
  return (
    <>
      <p>{tr`用空格分隔，或直接連續輸入假名。連續音別名（a か）請一行寫一個。`}</p>
      <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%' }} data-autofocus />
      <Check label={tr`跳過休止符`} checked={skip} onChange={setSkip} />
      <p className="hint">{tr`${words.length} 個歌詞／${targets.length} 個音符`}</p>
      <Buttons>
        <button
          className="default" disabled={!words.length}
          onClick={() => {
            const map = new Map(targets.map((n, i) => [n.id, words[i]]))
            editNotes(new Set(ids), (n) => ({ ...n, lyric: map.get(n.id) ?? n.lyric }))
            closeTop()
          }}
        >{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
