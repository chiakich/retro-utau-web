import { tr } from '../i18n'
import { useState } from 'react'
import { timeline } from '../core/pitch'
import { commit, get, set, setView, useStore, type Tool } from '../state/store'
import {
  applyCrossfade, applyFit, applyOptimized, fillLyrics, goFirst, goLast, insertLyrics, LENGTHS, MENUS, pressPlay, renderPitch, resetEnvelope, showBanks, showReadme, step, stopPlay,
  toggleMidi, toggleMidiRec, toggleMode2, toggleMtc, togglePause,
} from './actions'
import { useImage } from './dialogs/BankManager'
import { Icon, type IconName } from './icons'
import { PianoRoll } from './PianoRoll'
import { MenuBar } from './widgets'

function ToolButton({ icon, title, on, run, text }: { icon?: IconName; title: string; on?: boolean; run?: () => void; text?: string }) {
  return (
    <button className={`tool${on ? ' on' : ''}${text ? ' text' : ''}`} title={title} aria-label={title} aria-pressed={on} disabled={!run} onClick={run}>
      {icon && <Icon name={icon} />}{text}
    </button>
  )
}

const TOOLS: [Tool, IconName, string][] = [['select', 'select', tr`選取 (1)`], ['pencil', 'pencil', tr`鉛筆 (2)`], ['pitch', 'pitch', tr`音高 (3)`]]

function Tempo() {
  const tempo = useStore((s) => s.project.tempo)
  const [text, setText] = useState<string>()
  const done = () => {
    const v = Number(text?.normalize('NFKC'))
    if (text !== undefined && v >= 10 && v <= 512) commit({ ...get().project, tempo: v })
    setText(undefined)
  }
  return (
    <input
      id="tempo" className="tempo" type="text" inputMode="decimal" value={text ?? (Number.isInteger(tempo * 10) ? tempo.toFixed(1) : tempo.toFixed(2))}
      onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

function Status() {
  const { status, selection, project, view } = useStore()
  const tl = timeline(project.notes, project.tempo)
  const picked = tl.filter((t) => selection.has(t.note.id))
  const start = picked[0]?.start ?? 0
  const last = picked.at(-1)
  const length = last ? last.start + last.dur - start : (view.insertLength / 480) * (60000 / project.tempo)
  return (
    <div className="status-bar">
      <p className="status-bar-field sec" title={last ? tr`選取範圍的長度` : tr`插入長度`}>{(length / 1000).toFixed(6)} sec</p>
      <p className="status-bar-field sec" title={tr`選取範圍的開始時間`}>{(start / 1000).toFixed(6)} sec</p>
      <p className="status-bar-field grow">{status}</p>
      <p className="status-bar-field">{tr`選取`} {selection.size}</p>
    </div>
  )
}

export function MainWindow() {
  const { project, dirty, tool, view, playing, paused, midi, midiRec, mtc, wins, mainMaximized, bank } = useStore()
  const [lyric, setLyric] = useState('')
  const img = useImage(bank?.image)
  const insert = (text: string) => {
    insertLyrics(text)
    if (text === lyric) setLyric('')
  }
  return (
    <div className={`window main${mainMaximized ? ' maximized' : ''}`}>
      <div className={wins.length ? 'title-bar inactive' : 'title-bar'} onDoubleClick={() => set({ mainMaximized: !mainMaximized })}>
        <div className="title-bar-text"><Icon name="app" />{dirty && '*'}{project.name} - Retro UTAU</div>
        <div className="title-bar-controls">
          <button aria-label="Minimize" onClick={() => set({ mainMinimized: true })} />
          <button aria-label={mainMaximized ? 'Restore' : 'Maximize'} onClick={() => set({ mainMaximized: !mainMaximized })} />
          <button aria-label="Close" onClick={() => set({ mainMinimized: true })} />
        </div>
      </div>
      <MenuBar menus={MENUS} />
      <div className="top">
        <button className="portrait" title={bank ? tr`音源資訊` : tr`選擇音源`} onClick={bank ? showReadme : showBanks}>
          {img ? <img src={img} alt="" /> : <Icon name="voice" size={48} />}
        </button>
        <div className="fields">
          <label htmlFor="tempo">{tr`速度`}</label>
          <Tempo />
          <label htmlFor="snap">{tr`量化`}</label>
          <select id="snap" value={view.snap} onChange={(e) => setView({ snap: Number(e.target.value) })}>
            {LENGTHS.filter(([, t]) => [480, 240, 160, 120, 80, 60].includes(t)).map(([l, t]) => <option key={t} value={t}>{l}</option>)}
          </select>
          <label htmlFor="length">{tr`長度`}</label>
          <select id="length" value={view.insertLength} onChange={(e) => setView({ insertLength: Number(e.target.value) })}>
            {LENGTHS.map(([l, t]) => <option key={t} value={t}>{l}</option>)}
          </select>
        </div>
        <div className="toolbar">
          {TOOLS.map(([t, icon, label]) => <ToolButton key={t} icon={icon} title={label} on={tool === t} run={() => set({ tool: t })} />)}
          <i className="gap" />
          <ToolButton icon="zoomIn" title={tr`放大`} run={() => setView({ zoom: Math.min(480, view.zoom * 1.5) })} />
          <ToolButton icon="zoomOut" title={tr`縮小`} run={() => setView({ zoom: Math.max(16, view.zoom / 1.5) })} />
          <i className="gap" />
          <ToolButton icon="start" title={tr`跳到第一個音符`} run={goFirst} />
          <ToolButton icon="end" title={tr`跳到最後一個音符`} run={goLast} />
          <ToolButton icon="prevNote" title={tr`前一個音符 (←)`} run={() => step(-1)} />
          <ToolButton icon="nextNote" title={tr`後一個音符 (→)`} run={() => step(1)} />
          <i className="gap" />
          <ToolButton text="Mode2" title={tr`Mode2：用控制點與顫音調音高；關掉則是手繪的 Mode1 曲線`} on={project.mode2} run={toggleMode2} />
          <ToolButton text="Trace" title={tr`Trace：用灰線顯示 Mode1 的音高，方便照著描`} on={project.mode2 && view.trace} run={project.mode2 ? () => setView({ trace: !view.trace }) : undefined} />
          <ToolButton text="Render" title={tr`把 Mode2 音高寫成 Mode1 曲線`} run={project.mode2 ? renderPitch : undefined} />
        </div>
        <div className="fields">
          <label htmlFor="lyric">{tr`歌詞`}</label>
          <input
            id="lyric" className="lyric-box" type="text" value={lyric} onChange={(e) => setLyric(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && lyric.trim() && insert(lyric)}
          />
        </div>
        <div className="toolbar">
          <ToolButton icon="fillLyric" title={tr`把歌詞填進選取處開始的音符`} run={() => fillLyrics(lyric)} />
          <ToolButton icon="addNote" title={tr`用歌詞欄的文字插入音符 (Enter)`} run={() => insert(lyric)} />
          <ToolButton icon="addRest" title={tr`插入休止符`} run={() => insertLyrics('R')} />
          <i className="gap" />
          <ToolButton icon="play" title={tr`播放選取範圍；沒選就播全曲（空白鍵）`} on={playing && !paused} run={pressPlay} />
          <ToolButton icon="pause" title={tr`暫停／繼續`} on={paused} run={togglePause} />
          <ToolButton icon="stop" title={tr`停止`} run={stopPlay} />
          <i className="gap" />
          <span className="tag">MIDI</span>
          <ToolButton icon="rec" title={tr`MIDI 音符輸入：每按一個鍵就插入一個音符`} on={midiRec} run={() => void toggleMidiRec()} />
          <ToolButton icon="plug" title={tr`連接 MIDI IN`} on={midi} run={() => void toggleMidi()} />
          <ToolButton icon="speaker" title={tr`編輯時發出音高提示音`} on={view.keySound} run={() => setView({ keySound: !view.keySound })} />
          <i className="gap" />
          <ToolButton icon="loop" title={tr`跟隨 MTC 自動捲動`} on={mtc} run={() => void toggleMtc()} />
          <i className="gap" />
          <ToolButton icon="acpt" title={tr`ACPT：把自動調整的先行發聲與重疊寫進音符`} run={applyFit} />
          <ToolButton icon="p2p3" title={tr`P2P3 交叉淡化`} run={() => applyCrossfade('p2p3')} />
          <ToolButton icon="p1p4" title={tr`P1P4 交叉淡化`} run={() => applyCrossfade('p1p4')} />
          <ToolButton icon="opt" title={tr`交叉淡化最佳化：微調 STP 對齊重疊處的相位，避免聲音互相抵消（先按 ACPT 與 P2P3）`} run={() => void applyOptimized()} />
          <ToolButton icon="resetEnv" title={tr`重設包絡線`} run={resetEnvelope} />
        </div>
      </div>
      <PianoRoll />
      <Status />
    </div>
  )
}
