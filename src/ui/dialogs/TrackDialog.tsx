import { tr } from '../../i18n'
import { removeTrack, updateTrack, useTrack } from '../../state/track'
import { loadBacking } from '../actions'
import { Buttons, Check, Field, Num } from '../widgets'
import { closeTop } from './common'

export function TrackDialog() {
  const track = useTrack((s) => s.track)
  return (
    <>
      <p>{tr`跟歌聲一起播放的音檔，方便對拍。輸出 WAV 時不會混進去。`}</p>
      <fieldset>
        <legend>{track?.name ?? tr`（沒有伴奏）`}</legend>
        <Field label={tr`開始時間`}><Num value={track?.offset ?? 0} onChange={(offset) => updateTrack({ offset: offset ?? 0 })} /><span className="unit">{tr`ms，也可以拖曳樂譜下方的波形`}</span></Field>
        <Field label={tr`音量`}>
          <input type="range" min={0} max={150} value={track?.gain ?? 80} disabled={!track} onChange={(e) => updateTrack({ gain: Number(e.target.value) })} style={{ width: 150 }} />
          <span className="unit">{track?.gain ?? 80}%</span>
        </Field>
        <Check label={tr`靜音`} checked={track?.muted ?? false} disabled={!track} onChange={(muted) => updateTrack({ muted })} />
      </fieldset>
      <Buttons>
        <button onClick={() => void loadBacking()}>{tr`選擇音檔…`}</button>
        <button disabled={!track} onClick={removeTrack}>{tr`移除`}</button>
        <button className="default" onClick={closeTop}>{tr`關閉`}</button>
      </Buttons>
    </>
  )
}
