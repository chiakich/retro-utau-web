import { tr } from '../../i18n'
import { useState } from 'react'
import { listen, midiInputs } from '../../engine/midi'
import { cacheBytes, clearRenderCache } from '../../engine/session'
import { FACTORY_OPTIONS, MAX_WORKERS, options, saveOptions } from '../../state/options'
import { get, setView } from '../../state/store'
import { BEATS, showDefaults, showTrack } from '../actions'
import { Buttons, Check, Field, Num, Tabs } from '../widgets'
import { closeTop } from './common'

export function OptionsDialog() {
  const [o, setO] = useState(() => ({ ...options() }))
  const [v, setV] = useState(() => { const { ripple, keySound, followPlayback, beats } = get().view; return { ripple, keySound, followPlayback, beats } })
  const [used, setUsed] = useState(cacheBytes)
  const [inputs] = useState(midiInputs)
  const save = () => {
    saveOptions({ ...o, lyric: o.lyric.trim() || FACTORY_OPTIONS.lyric })
    setView(v)
    listen()
    closeTop()
  }
  const orFactory = (k: 'workers' | 'cacheMB' | 'voiceGain') => (x: number | undefined) => setO({ ...o, [k]: Math.round(x ?? FACTORY_OPTIONS[k]) })
  return (
    <>
      <Tabs
        tabs={[
          {
            label: tr`算繪`,
            body: (
              <>
                <Field label={tr`同時合成`}><Num value={o.workers} min={1} max={MAX_WORKERS} onChange={orFactory('workers')} /><span className="unit">{tr`個音符，這台最多 ${MAX_WORKERS}`}</span></Field>
                <Field label={tr`快取上限`}><Num value={o.cacheMB} min={0} max={4096} onChange={orFactory('cacheMB')} /><span className="unit">MB</span></Field>
                <div className="field-row">
                  <button onClick={() => { clearRenderCache(); setUsed(0) }}>{tr`清除快取`}</button><span className="hint">{tr`使用中 ${(used / 1048576).toFixed(1)} MB`}</span>
                </div>
                <Check label={tr`算繪時顯示 CMD 視窗`} checked={o.console} onChange={(console) => setO({ ...o, console })} />
              </>
            ),
          },
          {
            label: tr`編輯`,
            body: (
              <>
                <Field label={tr`新音符的歌詞`}><input type="text" value={o.lyric} onChange={(e) => setO({ ...o, lyric: e.target.value })} style={{ width: 64 }} /></Field>
                <Field label={tr`拍號`}><select value={v.beats} onChange={(e) => setV({ ...v, beats: Number(e.target.value) })}>{BEATS.map((b) => <option key={b} value={b}>{b}/4</option>)}</select></Field>
                <Check label={tr`改變長度時推移後面的音符`} checked={v.ripple} onChange={(ripple) => setV({ ...v, ripple })} />
                <Check label={tr`編輯時發出音高提示音`} checked={v.keySound} onChange={(keySound) => setV({ ...v, keySound })} />
                <div className="field-row"><button onClick={showDefaults}>{tr`音符預設值…`}</button></div>
              </>
            ),
          },
          {
            label: tr`播放`,
            body: (
              <>
                <Field label={tr`歌聲音量`}><Num value={o.voiceGain} min={0} max={200} onChange={orFactory('voiceGain')} /><span className="unit">{tr`%，只影響播放，不影響輸出`}</span></Field>
                <Check label={tr`播放時自動捲動`} checked={v.followPlayback} onChange={(followPlayback) => setV({ ...v, followPlayback })} />
                <div className="field-row"><button onClick={showTrack}>{tr`伴奏音軌…`}</button></div>
              </>
            ),
          },
          {
            label: 'MIDI',
            body: (
              <>
                <Field label={tr`輸入裝置`}>
                  <select value={o.midiIn} onChange={(e) => setO({ ...o, midiIn: e.target.value })} style={{ maxWidth: 200 }}>
                    <option value="">{tr`全部`}</option>
                    {[...new Set([...inputs, o.midiIn])].filter(Boolean).map((n) => <option key={n}>{n}</option>)}
                  </select>
                </Field>
                {!inputs.length && <p className="hint">{tr`按工具列的「連接 MIDI IN」之後，這裡會列出裝置。`}</p>}
              </>
            ),
          },
        ]}
      />
      <Buttons>
        <button className="default" onClick={save}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
