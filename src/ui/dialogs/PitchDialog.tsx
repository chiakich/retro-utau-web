import { tr } from '../../i18n'
import { useState } from 'react'
import { firstPointY, mode2At, timeline, vibratoAt } from '../../core/pitch'
import { DEFAULT_VIBRATO, isRest, type Mode2Pitch, type PitchShape, type Vibrato } from '../../core/types'
import { clean } from '../../core/ust'
import { defaults, saveDefaults } from '../../state/defaults'
import { editNotes, get, setStatus } from '../../state/store'
import { Buttons, Check, Field, Num, Tabs } from '../widgets'
import { Canvas, closeTop } from './common'

const W = 430
const H = 130
const SHAPES: [PitchShape, string][] = [['', tr`S 曲線`], ['s', tr`直線`], ['r', tr`R 曲線`], ['j', tr`J 曲線`]]

/** `y0` is where the note before leaves off, for a note that follows one. */
export function PitchPlot({ pitch, vib, dur, y0 }: { pitch?: Mode2Pitch; vib?: Vibrato; dur: number; y0?: number }) {
  const from = Math.min(-60, (pitch?.x ?? 0) - 20)
  const plot = (g: CanvasRenderingContext2D) => {
    const at = (ms: number) => (pitch ? mode2At(pitch, y0 ?? pitch.y, ms) * 10 : 0) + (vib && ms >= 0 ? vibratoAt(vib, dur, ms) : 0)
    const n = 400
    const ys = Array.from({ length: n + 1 }, (_, k) => at(from + ((dur - from) * k) / n))
    const span = Math.max(100, ...ys.map(Math.abs)) * 1.15
    const py = (c: number) => H / 2 - (c / span) * (H / 2)
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
    g.fillStyle = '#004000'
    const line = span > 800 ? 1200 : 100
    for (let c = -Math.floor(span / line) * line; c <= span; c += line) g.fillRect(0, Math.round(py(c)), W, 1)
    g.fillStyle = '#808000'
    g.fillRect(Math.round((-from / (dur - from)) * W), 0, 1, H)
    g.strokeStyle = '#00ff00'
    g.beginPath()
    ys.forEach((y, k) => (k ? g.lineTo((k / n) * W, py(y)) : g.moveTo(0, py(y))))
    g.stroke()
  }
  return <div className="sunken"><Canvas width={W} height={H} draw={plot} /></div>
}

export function PitchFields({ pitch, setPitch, follows }: { pitch: Mode2Pitch; setPitch: (p: Mode2Pitch) => void; follows?: boolean }) {
  const seg = (i: number, v: Partial<Mode2Pitch['segs'][number]>) => setPitch({ ...pitch, segs: pitch.segs.map((s, k) => (k === i ? { ...s, ...v } : s)) })
  return (
    <>
      <Field label={tr`起點`}><Num value={pitch.x} onChange={(x) => setPitch({ ...pitch, x: x ?? 0 })} /><span className="unit">ms</span></Field>
      {!follows && <Field label={tr`起點高度`}><Num value={pitch.y} onChange={(y) => setPitch({ ...pitch, y: y ?? 0 })} /><span className="unit">{tr`×10 音分`}</span></Field>}
      <div className="sunken-panel" style={{ height: 96 }}>
        <table>
          <thead><tr><th>#</th><th>{tr`寬度 (ms)`}</th><th>{tr`到達高度 (×10 音分)`}</th><th>{tr`形狀`}</th></tr></thead>
          <tbody>
            {pitch.segs.map((s, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td><Num value={s.w} min={0} onChange={(w) => seg(i, { w: w ?? 0 })} width={52} /></td>
                <td>{i === pitch.segs.length - 1 ? tr`0（音符本身）` : <Num value={s.y} onChange={(y) => seg(i, { y: y ?? 0 })} width={52} />}</td>
                <td><select value={s.m} onChange={(e) => seg(i, { m: e.target.value as PitchShape })}>{SHAPES.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="field-row">
        <button onClick={() => setPitch({ ...pitch, segs: [...pitch.segs, { w: 50, y: 0, m: '' }] })}>{tr`新增控制點`}</button>
        <button disabled={pitch.segs.length < 2} onClick={() => setPitch({ ...pitch, segs: pitch.segs.slice(0, -1) })}>{tr`移除最後一點`}</button>
      </div>
    </>
  )
}

export function VibratoFields({ vib, setVib }: { vib: Vibrato; setVib: (v: Vibrato) => void }) {
  // The presets that UTAU ships with.
  const presets: [string, Vibrato][] = [
    [tr`預設`, defaults().vibrato], [tr`強`, { ...DEFAULT_VIBRATO, cycle: 210, depth: 55 }], [tr`弱`, { ...DEFAULT_VIBRATO, cycle: 165, depth: 20 }],
  ]
  const v = (k: keyof Vibrato, label: string, unit: string, min = 0, max = Infinity) => (
    <Field label={label}><Num value={vib[k]} min={min} max={max} onChange={(x) => setVib({ ...vib, [k]: x ?? 0 })} /><span className="unit">{unit}</span></Field>
  )
  return (
    <>
      <div className="field-row">{presets.map(([l, p]) => <button key={l} onClick={() => setVib(p)}>{l}</button>)}</div>
      <div className="two-col">
        {v('length', tr`長度`, '%', 0, 100)}
        {v('cycle', tr`週期`, 'ms', 10)}
        {v('depth', tr`深度`, tr`音分`)}
        {v('fadeIn', tr`淡入`, '%', 0, 100)}
        {v('fadeOut', tr`淡出`, '%', 0, 100)}
        {v('phase', tr`相位`, '%', -100, 100)}
        {v('height', tr`高度`, '%', -100, 100)}
      </div>
    </>
  )
}

export function PitchDialog({ ids }: { ids: number[] }) {
  const [ctx] = useState(() => {
    const { project } = get()
    const tl = timeline(project.notes, project.tempo)
    const i = project.notes.findIndex((n) => n.id === ids[0])
    return { mode2: project.mode2, note: tl[i].note, dur: tl[i].dur, y0: firstPointY(tl, i), follows: i > 0 && !isRest(project.notes[i - 1]) }
  })
  const [pitch, setPitch] = useState<Mode2Pitch | undefined>(ctx.note.pitch)
  const [vib, setVib] = useState<Vibrato | undefined>(ctx.note.vibrato)
  const asDefault = (d: Parameters<typeof saveDefaults>[0]) => (
    <div className="field-row"><button onClick={() => { saveDefaults(d); setStatus(tr`已設為預設值`) }}>{tr`設為預設值`}</button></div>
  )
  return (
    <>
      {!ctx.mode2 && <p>{tr`專案現在用 Mode1，這裡的 Mode2 設定不會發聲。要用它，請打開工具列的 Mode2。`}</p>}
      <PitchPlot pitch={pitch} vib={vib} dur={ctx.dur} y0={ctx.follows ? ctx.y0 : undefined} />
      <Tabs
        tabs={[
          {
            label: tr`音高 (Mode2)`,
            body: (
              <>
                <Check label={tr`使用音高曲線`} checked={!!pitch} onChange={(on) => setPitch(on ? (ctx.note.pitch ?? defaults().pitch) : undefined)} />
                {pitch && <PitchFields pitch={pitch} setPitch={setPitch} follows={ctx.follows} />}
                {pitch && asDefault({ pitch })}
              </>
            ),
          },
          {
            label: tr`顫音`,
            body: (
              <>
                <Check label={tr`使用顫音`} checked={!!vib} onChange={(on) => setVib(on ? (ctx.note.vibrato ?? defaults().vibrato) : undefined)} />
                {vib && <VibratoFields vib={vib} setVib={setVib} />}
                {vib && asDefault({ vibrato: vib })}
              </>
            ),
          },
        ]}
      />
      <Buttons>
        <button className="default" onClick={() => { editNotes(new Set(ids), (n) => (isRest(n) ? n : clean({ ...n, pitch, vibrato: vib }))); closeTop() }}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
