import { tr } from '../../i18n'
import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { crossfade, envelopePoints, layout } from '../../core/timing'
import { DEFAULT_ENVELOPE, type Envelope, type Note } from '../../core/types'
import { clean } from '../../core/ust'
import { defaults } from '../../state/defaults'
import { editNotes, get } from '../../state/store'
import { Buttons, Field, Num } from '../widgets'
import { Canvas, closeTop, pos } from './common'

const H = 170

/** The graph and its numbers. */
export function EnvelopeEditor({ env, setEnv, length }: { env: Envelope; setEnv: Dispatch<SetStateAction<Envelope>>; length: number }) {
  const grab = useRef<number | undefined>(undefined)
  const W = 430
  const pts = envelopePoints(env, length)
  const px = (ms: number) => 8 + (ms / length) * (W - 16)
  const py = (v: number) => H - 10 - (v / 200) * (H - 20)
  const put = (k: keyof Envelope) => (v: number | undefined) => setEnv((e) => ({ ...e, [k]: v ?? 0 }))
  const five = env.p5 !== undefined

  const move = (x: number, y: number) => {
    const i = grab.current
    if (i === undefined) return
    const ms = Math.round((Math.max(0, Math.min(length, ((x - 8) / (W - 16)) * length))) * 10) / 10
    const v = Math.round(Math.max(0, Math.min(200, ((H - 10 - y) / (H - 20)) * 200)))
    const fromEnd = length - ms
    const r = (n: number) => Math.round(Math.max(0, n) * 10) / 10
    setEnv((e) => {
      const last = pts.length - 1
      if (i === 0) return { ...e, p1: ms, p2: r(e.p1 + e.p2 - ms), v1: v }
      if (i === 1) return { ...e, p2: r(ms - e.p1), v2: v }
      if (i === last) return { ...e, p4: r(fromEnd), p3: r(e.p4 + e.p3 - fromEnd), v4: v }
      if (i === last - 1) return { ...e, p3: r(fromEnd - e.p4), v3: v }
      return { ...e, p5: r(ms - e.p1 - e.p2), v5: v }
    })
  }

  return (
    <>
      <div className="sunken">
        <Canvas
          width={W} height={H}
          draw={(g) => {
            g.fillStyle = '#000'
            g.fillRect(0, 0, W, H)
            g.fillStyle = '#004000'
            for (let v = 0; v <= 200; v += 50) g.fillRect(8, Math.round(py(v)), W - 16, 1)
            g.fillStyle = '#00a000'
            g.fillText('100', 10, py(100) - 3)
            g.strokeStyle = '#00ff00'
            g.beginPath()
            pts.forEach(([ms, v], i) => (i ? g.lineTo(px(ms), py(v)) : g.moveTo(px(ms), py(v))))
            g.stroke()
            pts.forEach(([ms, v]) => {
              g.fillStyle = '#ffff00'
              g.fillRect(Math.round(px(ms)) - 3, Math.round(py(v)) - 3, 7, 7)
            })
          }}
          onPointerDown={(e) => {
            const { x, y } = pos(e)
            const d = pts.map(([ms, v]) => Math.hypot(px(ms) - x, py(v) - y))
            const best = d.indexOf(Math.min(...d))
            if (d[best] > 14) return
            grab.current = best
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => { const { x, y } = pos(e); move(x, y) }}
          onPointerUp={() => (grab.current = undefined)}
        />
      </div>
      <div className="grid-nums">
        {(['p1', 'p2', 'p3', 'p4'] as const).map((k) => <Field key={k} label={k} width={18}><Num value={env[k]} onChange={put(k)} width={52} /></Field>)}
        <Field label="p5" width={18}><Num value={env.p5} onChange={(v) => setEnv((e) => ({ ...e, p5: v, v5: v === undefined ? undefined : (e.v5 ?? 100) }))} width={52} /></Field>
        {(['v1', 'v2', 'v3', 'v4'] as const).map((k) => <Field key={k} label={k} width={18}><Num value={env[k]} onChange={put(k)} width={52} /></Field>)}
        <Field label="v5" width={18}><Num value={env.v5} onChange={(v) => five && put('v5')(v)} width={52} /></Field>
      </div>
    </>
  )
}

export function EnvelopeDialog({ ids }: { ids: number[] }) {
  const [ctx] = useState(() => {
    const { project, bank } = get()
    const index = project.notes.findIndex((n) => n.id === ids[0])
    const { phones, tl } = layout(project.notes, project.tempo, bank)
    return { index, phones, note: project.notes[index], length: phones[index]?.length || tl[index].dur }
  })
  const [env, setEnv] = useState<Envelope>(ctx.note.envelope ?? DEFAULT_ENVELOPE)
  const [timing, setTiming] = useState<Pick<Note, 'preutter' | 'overlap'>>({ preutter: ctx.note.preutter, overlap: ctx.note.overlap })
  const [timed, setTimed] = useState(false)

  return (
    <>
      <EnvelopeEditor env={env} setEnv={setEnv} length={ctx.length} />
      <div className="field-row">
        <button onClick={() => setEnv(defaults().envelope ?? DEFAULT_ENVELOPE)}>{tr`重設`}</button>
        <button onClick={() => setEnv((e) => crossfade(ctx.phones, ctx.index, 'p2p3') ?? e)}>P2P3</button>
        <button onClick={() => setEnv((e) => crossfade(ctx.phones, ctx.index, 'p1p4') ?? e)}>P1P4</button>
        <button
          title={tr`把超出音符長度的控制點拉回來`}
          onClick={() => setEnv((e) => {
            const x = envelopePoints(e, ctx.length).map(([ms]) => ms)
            const r = (n: number) => Math.round(n * 10) / 10
            const end = x.length - 1
            return { ...e, p1: r(x[0]), p2: r(x[1] - x[0]), ...(e.p5 !== undefined ? { p5: r(x[2] - x[1]) } : {}), p3: r(x[end] - x[end - 1]), p4: r(ctx.length - x[end]) }
          })}
        >{tr`修正`}</button>
        <span className="hint">{tr`時間 ms，音量 %`}</span>
      </div>
      <div className="field-row">
        <Field label={tr`先行發聲`} width={52}><Num value={timing.preutter} placeholder={String(ctx.phones[ctx.index]?.oto.preutter ?? '')} onChange={(v) => { setTiming((t) => ({ ...t, preutter: v })); setTimed(true) }} width={52} /></Field>
        <Field label={tr`重疊`} width={28}><Num value={timing.overlap} placeholder={String(ctx.phones[ctx.index]?.oto.overlap ?? '')} onChange={(v) => { setTiming((t) => ({ ...t, overlap: v })); setTimed(true) }} width={52} /></Field>
        <button onClick={() => { setTiming({}); setTimed(true) }}>{tr`還原成原音設定`}</button>
      </div>
      <Buttons>
        <button className="default" onClick={() => { editNotes(new Set(ids), (n) => clean({ ...n, envelope: env, ...(timed && { preutter: undefined, overlap: undefined, ...timing }) })); closeTop() }}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
