import { tr } from '../../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { average, bridge, drawLine, likelihood, scale, smooth, unvoice, type Range } from '../../core/frq'
import { toneName } from '../../core/pitch'
import type { Oto } from '../../core/types'
import { frqNameOf, join, type Voicebank } from '../../core/voicebank'
import { encodeFrq, parseFrq, wavRate, type FrqTrack } from '../../core/wav'
import { audio, play } from '../../engine/player'
import { analysePitch, clearRenderCache, tryPitch } from '../../engine/session'
import { saveBankFile } from '../../state/storage'
import { get, set, setStatus } from '../../state/store'
import { pickSave } from '../files'
import { Buttons, msgBox } from '../widgets'
import { Canvas, closeTop, pos } from './common'

const WAVE_H = 60
const H = 300
const AXIS_W = 34
const BINS = 160

interface Source {
  wav: Uint8Array
  x: Float32Array
  /** Length of one frame. */
  frameMs: number
  ms: number
  lo: number
  hi: number
  picture: HTMLCanvasElement
}

const toneOf = (hz: number) => 69 + 12 * Math.log2(hz / 440)
const hzOf = (tone: number) => 440 * 2 ** ((tone - 69) / 12)

/** Darker where a pitch fits the sound better, so a wrong line stands out. */
function paintLikelihood(x: Float32Array, frames: number, hop: number, lo: number, hi: number): HTMLCanvasElement {
  const cv = document.createElement('canvas')
  cv.width = frames
  cv.height = BINS
  const g = cv.getContext('2d')!
  const img = g.createImageData(frames, BINS)
  const map = likelihood(x, 44100, hop, frames, lo, hi, BINS)
  for (let f = 0; f < frames; f++) {
    for (let k = 0; k < BINS; k++) {
      const v = 255 - 150 * map[f * BINS + k] ** 4
      img.data.set([v, v, 255 - (255 - v) * 0.6, 255], ((BINS - 1 - k) * frames + f) * 4)
    }
  }
  g.putImageData(img, 0, 0)
  return cv
}

type Drag = { kind: 'draw'; last: [number, number]; base: Float64Array } | { kind: 'range'; from: number }

export function FrqEditor({ bank, oto }: { bank: Voicebank; oto: Oto }) {
  const path = join(oto.dir, oto.file)
  const [src, setSrc] = useState<Source>()
  const [track, setTrack] = useState<FrqTrack>()
  const [past, setPast] = useState<Float64Array[]>([])
  const [range, setRange] = useState<Range>()
  const [view, setView] = useState<[number, number]>([0, 1])
  const [tool, setTool] = useState<'draw' | 'range'>('draw')
  const [hover, setHover] = useState('')
  const [error, setError] = useState('')
  const drag = useRef<Drag | undefined>(undefined)

  useEffect(() => {
    let live = true
    void (async () => {
      const blob = await bank.read(path)
      if (!blob) throw new Error(tr`找不到 ${path}`)
      const wav = new Uint8Array(await blob.arrayBuffer())
      const buf = await audio().decodeAudioData(await blob.arrayBuffer())
      const old = await bank.read(frqNameOf(path))
      const t = (old && parseFrq(new Uint8Array(await old.arrayBuffer()))) ?? parseFrq(await analysePitch(wav))!
      if (!live) return
      const x = new Float32Array(buf.getChannelData(0))
      const frameMs = (t.hop * 1000) / wavRate(wav)
      const voiced = [...t.f0].filter((hz) => hz > 0)
      const mid = t.avg > 0 ? t.avg : 220
      const lo = Math.max(50, Math.min(mid / 2.4, ...voiced.map((hz) => hz * 0.9)))
      const hi = Math.min(1600, Math.max(mid * 2.4, ...voiced.map((hz) => hz * 1.1)))
      setSrc({ wav, x, frameMs, ms: buf.duration * 1000, lo, hi, picture: paintLikelihood(x, t.f0.length, (frameMs * 44100) / 1000, lo, hi) })
      setTrack(t)
      setView([0, buf.duration * 1000])
    })().catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => { live = false }
  }, [bank, path])

  const avg = useMemo(() => (track ? average(track.f0) : 0), [track])
  if (error) return <p>{error}</p>
  if (!src || !track) return <p>{tr`讀取中…`}</p>

  const n = track.f0.length
  const [v0, v1] = view
  const all: Range = range ?? [0, n]
  const change = (f0: Float64Array, from = track.f0) => {
    setPast((p) => [...p.slice(-99), from])
    setTrack({ ...track, f0 })
  }
  const undo = () => {
    const f0 = past.at(-1)
    if (!f0) return
    setTrack({ ...track, f0 })
    setPast(past.slice(0, -1))
  }
  const table = () => encodeFrq({ ...track, avg })

  const span = Math.log2(src.hi / src.lo)
  const px = (ms: number, w: number) => AXIS_W + ((ms - v0) / (v1 - v0)) * (w - AXIS_W)
  const py = (hz: number) => WAVE_H + (1 - Math.log2(hz / src.lo) / span) * (H - WAVE_H)
  const frameAt = (x: number, w: number) => Math.max(0, Math.min(n - 1, Math.round((v0 + ((x - AXIS_W) / (w - AXIS_W)) * (v1 - v0)) / src.frameMs)))
  const hzAt = (y: number) => src.lo * 2 ** (span * (1 - Math.max(0, Math.min(1, (y - WAVE_H) / (H - WAVE_H)))))

  const zoom = (k: number, at = (v0 + v1) / 2) => {
    const w = Math.max(60, Math.min(src.ms, (v1 - v0) * k))
    const a = Math.max(0, Math.min(src.ms - w, at - ((at - v0) / (v1 - v0)) * w))
    setView([a, a + w])
  }

  const again = async () => {
    try {
      const t = parseFrq(await analysePitch(src.wav))
      // Only the marked part is taken over, if there is one.
      if (t) change(track.f0.map((hz, i) => (i >= all[0] && i < all[1] ? (t.f0[i] ?? 0) : hz)))
    } catch (e) {
      void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
  }
  const sing = async () => {
    try {
      play(await tryPitch(src.wav, table(), oto, Math.max(24, Math.min(107, Math.round(toneOf(avg || 220))))))
    } catch (e) {
      void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
  }
  const save = async () => {
    const f = { path: frqNameOf(path), blob: new Blob([table()]) }
    try {
      bank.setFile(f.path, f.blob)
      // Renders are kept by sample name, which does not tell that its table has changed.
      clearRenderCache()
      set({ bankRev: get().bankRev + 1 })
      await saveBankFile(bank.id, f)
      setStatus(tr`已儲存 ${path} 的頻率表`)
      closeTop()
    } catch (e) {
      void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
  }
  const exportFrq = async () => {
    const target = await pickSave(frqNameOf(oto.file), tr`頻率表`, 'application/octet-stream', '.frq')
    if (target) await target.write(new Blob([table()]))
  }

  return (
    <div className="frq">
      <div className="field-row">
        <input type="radio" id="frq-draw" checked={tool === 'draw'} onChange={() => setTool('draw')} /><label htmlFor="frq-draw">{tr`描線`}</label>
        <input type="radio" id="frq-range" checked={tool === 'range'} onChange={() => setTool('range')} /><label htmlFor="frq-range">{tr`選取一段`}</label>
        <span className="hint">{tr`顏色越深，越可能是真正的音高`}</span>
      </div>
      <div className="sunken">
        <Canvas
          height={H}
          style={{ cursor: tool === 'draw' ? 'crosshair' : 'col-resize' }}
          draw={(g, w) => {
            g.fillStyle = '#fff'
            g.fillRect(0, 0, w, H)
            g.save()
            g.beginPath()
            g.rect(AXIS_W, 0, w - AXIS_W, H)
            g.clip()
            g.imageSmoothingEnabled = false
            const a = px(-src.frameMs / 2, w)
            g.drawImage(src.picture, a, WAVE_H, px((n - 0.5) * src.frameMs, w) - a, H - WAVE_H)
            if (range) {
              g.fillStyle = 'rgba(0, 0, 128, 0.18)'
              const r = px((range[0] - 0.5) * src.frameMs, w)
              g.fillRect(r, 0, px((range[1] - 0.5) * src.frameMs, w) - r, H)
            }
            g.fillStyle = '#202060'
            const per = src.x.length / src.ms
            for (let c = AXIS_W; c < w; c++) {
              const from = Math.floor((v0 + ((v1 - v0) * (c - AXIS_W)) / (w - AXIS_W)) * per)
              const to = Math.max(from + 1, Math.floor((v0 + ((v1 - v0) * (c + 1 - AXIS_W)) / (w - AXIS_W)) * per))
              let [lo, hi] = [0, 0]
              for (let i = from; i < to && i < src.x.length; i++) {
                if (src.x[i] < lo) lo = src.x[i]
                if (src.x[i] > hi) hi = src.x[i]
              }
              g.fillRect(c, WAVE_H / 2 - hi * (WAVE_H / 2 - 3), 1, Math.max(1, (hi - lo) * (WAVE_H / 2 - 3)))
            }
            // The part of the sample that oto.ini uses.
            g.fillStyle = '#0000c0'
            g.fillRect(Math.round(px(oto.offset, w)), 0, 1, H)
            g.fillRect(Math.round(px(oto.cutoff < 0 ? oto.offset - oto.cutoff : src.ms - oto.cutoff, w)), 0, 1, H)
            if (avg) {
              g.setLineDash([3, 3])
              g.strokeStyle = '#008000'
              g.beginPath()
              g.moveTo(AXIS_W, py(avg))
              g.lineTo(w, py(avg))
              g.stroke()
              g.setLineDash([])
            }
            g.strokeStyle = '#e00000'
            g.lineWidth = 2
            g.beginPath()
            track.f0.forEach((hz, i) => {
              if (!(hz > 0)) return
              const [X, Y] = [px(i * src.frameMs, w), py(hz)]
              if (track.f0[i - 1] > 0) g.lineTo(X, Y)
              else {
                g.moveTo(X - 1, Y)
                g.lineTo(X, Y)
              }
            })
            g.stroke()
            g.restore()
            g.fillStyle = '#c0c0c0'
            g.fillRect(0, 0, AXIS_W, H)
            g.fillStyle = '#000'
            for (let t = Math.ceil(toneOf(src.lo)); t <= toneOf(src.hi); t++) {
              if (t % 12 !== 0 && t % 12 !== 7) continue
              g.fillText(toneName(t), 4, Math.round(py(hzOf(t))) + 4)
              g.fillRect(AXIS_W - 4, Math.round(py(hzOf(t))), 4, 1)
            }
          }}
          onPointerDown={(e) => {
            const { x, y } = pos(e)
            const w = e.currentTarget.clientWidth
            if (e.button !== 0 || x < AXIS_W) return
            e.currentTarget.setPointerCapture(e.pointerId)
            const i = frameAt(x, w)
            if (tool === 'range' || e.shiftKey || y < WAVE_H) {
              drag.current = { kind: 'range', from: i }
              return setRange(undefined)
            }
            const at: [number, number] = [i, hzAt(y)]
            drag.current = { kind: 'draw', last: at, base: track.f0 }
            setTrack({ ...track, f0: drawLine(track.f0, at, at) })
          }}
          onPointerMove={(e) => {
            const { x, y } = pos(e)
            const i = frameAt(x, e.currentTarget.clientWidth)
            const d = drag.current
            if (d?.kind === 'range') return setRange(i === d.from ? undefined : [Math.min(i, d.from), Math.max(i, d.from) + 1])
            const hz = d ? hzAt(y) : track.f0[i]
            setHover(`${Math.round(i * src.frameMs)} ms  ${hz > 0 ? `${hz.toFixed(1)} Hz  ${toneName(Math.round(toneOf(hz)))}` : tr`無音高`}`)
            if (!d) return
            // Moves can arrive faster than renders, so this builds on the latest state.
            const from = d.last
            setTrack((t) => t && { ...t, f0: drawLine(t.f0, from, [i, hz]) })
            d.last = [i, hz]
          }}
          onPointerUp={() => {
            const d = drag.current
            drag.current = undefined
            if (d?.kind === 'draw') setPast((p) => [...p.slice(-99), d.base])
          }}
          onWheel={(e) => {
            const at = v0 + ((pos(e).x - AXIS_W) / (e.currentTarget.clientWidth - AXIS_W)) * (v1 - v0)
            if (e.ctrlKey || e.metaKey) return zoom(e.deltaY > 0 ? 1.2 : 1 / 1.2, at)
            const move = Math.max(-v0, Math.min(src.ms - v1, ((e.deltaX || e.deltaY) / 600) * (v1 - v0)))
            setView([v0 + move, v1 + move])
          }}
        />
      </div>
      <div className="field-row status">
        <span>{oto.file}</span><span>{avg ? tr`平均 ${avg.toFixed(1)} Hz（${toneName(Math.round(toneOf(avg)))}）` : tr`無音高`}</span><span>{hover}</span>
      </div>
      <fieldset>
        <legend>{range ? tr`修改選取的部分` : tr`修改整個取樣`}</legend>
        <div className="tools">
          <button onClick={() => change(scale(track.f0, all, 2))}>{tr`高八度`}</button>
          <button onClick={() => change(scale(track.f0, all, 0.5))}>{tr`低八度`}</button>
          <button disabled={!range} onClick={() => range && change(bridge(track.f0, range))}>{tr`前後相連`}</button>
          <button onClick={() => change(smooth(track.f0, all))}>{tr`平滑`}</button>
          <button onClick={() => change(unvoice(track.f0, all))}>{tr`設為無音高`}</button>
          <button onClick={() => void again()}>{tr`重新分析`}</button>
          <button disabled={!past.length} onClick={undo}>{tr`復原`}</button>
        </div>
      </fieldset>
      <div className="field-row">
        <button onClick={() => (range ? setView([range[0] * src.frameMs, Math.max(range[0] * src.frameMs + 60, range[1] * src.frameMs)]) : zoom(0.5))}>{tr`放大`}</button>
        <button onClick={() => setView([0, src.ms])}>{tr`顯示全部`}</button>
        <button onClick={() => play(new Float32Array(src.x))}>{tr`聽原音`}</button>
        <button title={tr`用現在的頻率表唱一個長音；聽起來破音或走音，就是表有錯`} onClick={() => void sing()}>{tr`試唱`}</button>
      </div>
      <Buttons>
        <button onClick={() => void exportFrq()}>{tr`輸出 .frq…`}</button>
        <button className="default" onClick={() => void save()}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </div>
  )
}
