import { lang, tr } from '../../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { frqNameOf, join } from '../../core/voicebank'
import { parseFrq, type FrqTrack } from '../../core/wav'
import { audio, play } from '../../engine/player'
import { saveBankFile } from '../../state/storage'
import { get, openWin, set, setStatus, useStore } from '../../state/store'
import type { Oto } from '../../core/types'
import { pickSave } from '../files'
import { Buttons, Field, msgBox, Num } from '../widgets'
import { Canvas, pos } from './common'
import { FrqEditor } from './FrqEditor'

const H = 170
type Handle = 'offset' | 'consonant' | 'cutoff' | 'preutter' | 'overlap'

interface Sample {
  x: Float32Array<ArrayBuffer>
  ms: number
  frq?: FrqTrack
}

const NUMS: [Handle, string][] = [['offset', tr`左邊界`], ['overlap', tr`重疊`], ['preutter', tr`先行發聲`], ['consonant', tr`固定範圍`], ['cutoff', tr`右邊界`]]

export function OtoEditor({ initial }: { initial?: string }) {
  const bank = useStore((s) => s.bank)!
  useStore((s) => s.bankRev)
  const [list, setList] = useState<Oto[]>(() => bank.otos.map((o) => ({ ...o })))
  const [at, setAt] = useState(() => {
    const hit = initial ? bank.find(initial, 60) : undefined
    return Math.max(0, hit ? bank.otos.indexOf(hit) : 0)
  })
  const [filter, setFilter] = useState('')
  const [sample, setSample] = useState<Sample>()
  const [changed, setChanged] = useState(false)
  const [viewMs, setViewMs] = useState<[number, number]>([0, 1000])
  const grab = useRef<Handle | undefined>(undefined)
  const row = useRef<HTMLTableRowElement>(null)
  const o = list[at]
  const path = o && join(o.dir, o.file)
  // A new object once the table is made or edited.
  const frqFile = path ? bank.file(frqNameOf(path)) : undefined

  useEffect(() => {
    let live = true
    setSample(undefined)
    if (!path) return
    void (async () => {
      const wav = await bank.read(path)
      if (!wav) return
      const buf = await audio().decodeAudioData(await wav.arrayBuffer())
      const frqBlob = await bank.read(frqNameOf(path))
      const frq = frqBlob && parseFrq(new Uint8Array(await frqBlob.arrayBuffer()))
      if (!live) return
      const x = new Float32Array(buf.getChannelData(0))
      setSample({ x, ms: buf.duration * 1000, frq })
      setViewMs([0, buf.duration * 1000])
    })().catch(() => live && setStatus(tr`無法讀取 ${path}`))
    return () => { live = false }
  }, [bank, path, frqFile])

  // Braces matter: newer Chrome returns a promise from scrollIntoView, which React would call as a cleanup.
  useEffect(() => { void row.current?.scrollIntoView({ block: 'nearest' }) }, [at])

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return list.map((x, i) => ({ x, i })).filter(({ x }) => !q || x.alias.toLowerCase().includes(q) || x.file.toLowerCase().includes(q))
  }, [list, filter])

  if (!o) return <p>{tr`這個音源沒有原音。`}</p>

  const patch = (v: Partial<Oto>) => {
    setList((l) => l.map((x, i) => (i === at ? { ...x, ...v } : x)))
    setChanged(true)
  }
  const total = sample?.ms ?? 1000
  const [v0, v1] = viewMs
  const endMs = o.cutoff < 0 ? o.offset - o.cutoff : total - o.cutoff
  const marks: Record<Handle, number> = { offset: o.offset, overlap: o.offset + o.overlap, preutter: o.offset + o.preutter, consonant: o.offset + o.consonant, cutoff: endMs }
  const COLORS: Record<Handle, string> = { offset: '#0000c0', overlap: '#00a000', preutter: '#e00000', consonant: '#c04080', cutoff: '#0000c0' }

  const moveTo = (h: Handle, ms: number) => {
    const m = Math.round(Math.max(0, Math.min(total, ms)))
    if (h === 'cutoff') return patch({ cutoff: o.cutoff < 0 ? Math.min(-1, o.offset - m) : total - m > 0 ? Math.round(total - m) : 0 })
    if (h !== 'offset') return patch({ [h]: h === 'consonant' ? Math.max(0, m - o.offset) : m - o.offset })
    // Moving the left edge keeps every other line where it is in the file.
    const d = m - o.offset
    patch({ offset: m, consonant: Math.max(0, o.consonant - d), preutter: o.preutter - d, overlap: o.overlap - d, cutoff: o.cutoff < 0 ? Math.min(-1, o.cutoff + d) : o.cutoff })
  }

  const saveAll = async () => {
    bank.otos = list.map((x) => ({ ...x }))
    bank.reindex()
    try {
      for (const f of bank.otoFiles()) {
        bank.setFile(f.path, f.blob)
        await saveBankFile(bank.id, f)
      }
      setChanged(false)
      set({ bankRev: get().bankRev + 1 })
      setStatus(tr`已儲存原音設定`)
    } catch (e) {
      void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
  }
  const exportOto = async () => {
    const file = bank.otoFiles().find((f) => f.path === join(o.dir, 'oto.ini'))
    const target = file && (await pickSave('oto.ini', tr`原音設定`, 'text/plain', '.ini'))
    if (target && file) await target.write(file.blob)
  }
  const listen = (whole: boolean) => {
    if (!sample) return
    const a = whole ? 0 : Math.max(0, Math.round((o.offset * sample.x.length) / total))
    const b = whole ? sample.x.length : Math.round((endMs * sample.x.length) / total)
    play(sample.x.slice(a, Math.max(a, b)))
  }

  return (
    <div className="oto">
      <div className="oto-top">
        <div className="oto-list">
          <Field label={tr`搜尋`} width={30}><input type="text" value={filter} onChange={(e) => setFilter(e.target.value)} /></Field>
          <div className="sunken-panel">
            <table className="interactive">
              <thead><tr><th>{tr`檔案`}</th><th>{tr`別名`}</th><th>{tr`左邊界`}</th><th>{tr`固定`}</th><th>{tr`右邊界`}</th><th>{tr`先行`}</th><th>{tr`重疊`}</th></tr></thead>
              <tbody>
                {shown.map(({ x, i }) => (
                  <tr key={i} ref={i === at ? row : undefined} className={i === at ? 'highlighted' : ''} onClick={() => setAt(i)}>
                    <td>{join(x.dir, x.file)}</td><td>{x.alias}</td><td>{x.offset}</td><td>{x.consonant}</td><td>{x.cutoff}</td><td>{x.preutter}</td><td>{x.overlap}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <fieldset className="oto-params">
          <legend>{tr`參數`}</legend>
          <Field label={tr`別名`} width={lang === 'ja' ? 88 : 56}><input type="text" value={o.alias} onChange={(e) => patch({ alias: e.target.value })} style={{ width: 76 }} /></Field>
          {NUMS.map(([k, label]) => (
            <Field key={k} label={label} width={lang === 'ja' ? 88 : 56}><Num value={o[k]} onChange={(v) => patch({ [k]: v ?? 0 })} width={76} /></Field>
          ))}
          <button onClick={() => listen(false)}>{tr`試聽範圍`}</button>
          <button onClick={() => listen(true)}>{tr`試聽全部`}</button>
          <button onClick={() => { setList((l) => [...l.slice(0, at + 1), { ...o, alias: `${o.alias}2` }, ...l.slice(at + 1)]); setAt(at + 1); setChanged(true) }}>{tr`複製成新別名`}</button>
        </fieldset>
      </div>
      <div className="sunken">
        <Canvas
          height={H}
          draw={(g, w) => {
            const px = (ms: number) => ((ms - v0) / (v1 - v0)) * w
            g.fillStyle = '#fff'
            g.fillRect(0, 0, w, H)
            g.fillStyle = '#c8d4ff'
            g.fillRect(0, 0, px(o.offset), H)
            g.fillRect(px(endMs), 0, w - px(endMs), H)
            g.fillStyle = '#ffd8e8'
            g.fillRect(px(o.offset), 0, px(marks.consonant) - px(o.offset), H)
            if (sample) {
              const { x, frq } = sample
              const per = x.length / total
              g.fillStyle = '#202060'
              for (let c = 0; c < w; c++) {
                const a = Math.floor((v0 + ((v1 - v0) * c) / w) * per)
                const b = Math.max(a + 1, Math.floor((v0 + ((v1 - v0) * (c + 1)) / w) * per))
                let lo = 0
                let hi = 0
                for (let i = a; i < b && i < x.length; i++) {
                  if (x[i] < lo) lo = x[i]
                  if (x[i] > hi) hi = x[i]
                }
                g.fillRect(c, H / 2 - hi * (H / 2 - 4), 1, Math.max(1, (hi - lo) * (H / 2 - 4)))
              }
              if (frq && frq.avg > 0) {
                g.fillStyle = '#e08000'
                frq.f0.forEach((hz, i) => {
                  if (hz > 0) g.fillRect(px((i * frq.hop * 1000) / 44100), H / 2 - Math.log2(hz / frq.avg) * (H / 2), 2, 2)
                })
              }
            } else {
              g.fillStyle = '#808080'
              g.fillText(tr`讀取中…`, 8, 16)
            }
            for (const [k, label] of NUMS) {
              const X = Math.round(px(marks[k]))
              g.fillStyle = COLORS[k]
              g.fillRect(X, 0, 1, H)
              const y = { offset: 12, cutoff: 12, preutter: 26, overlap: 40, consonant: H - 6 }[k]
              g.fillText(label, k === 'cutoff' ? X - g.measureText(label).width - 3 : X + 3, y)
            }
          }}
          style={{ cursor: 'ew-resize', touchAction: 'none' }}
          onPointerDown={(e) => {
            const w = e.currentTarget.clientWidth
            const x = pos(e).x
            const near = NUMS.map(([k]) => ({ k, d: Math.abs(((marks[k] - v0) / (v1 - v0)) * w - x) })).sort((a, b) => a.d - b.d)[0]
            if (near.d > 8) return
            grab.current = near.k
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => grab.current && moveTo(grab.current, v0 + (pos(e).x / e.currentTarget.clientWidth) * (v1 - v0))}
          onPointerUp={() => (grab.current = undefined)}
        />
      </div>
      <div className="field-row">
        <button onClick={() => { const c = o.offset + o.consonant / 2; const s = Math.max(60, (v1 - v0) / 4); setViewMs([Math.max(0, c - s), Math.min(total, c + s)]) }}>{tr`放大子音`}</button>
        <button onClick={() => setViewMs([0, total])}>{tr`顯示全部`}</button>
        <button onClick={() => openWin({ title: tr`頻率表：${o.file}`, icon: 'wav', modal: true, width: Math.min(720, innerWidth - 20), body: <FrqEditor bank={bank} oto={o} /> })}>{tr`編輯頻率表…`}</button>
        <span className="hint">{sample?.frq ? tr`平均音高 ${sample.frq.avg.toFixed(1)} Hz（橘點為頻率表）` : tr`頻率表會在第一次算繪時產生`}</span>
      </div>
      <Buttons>
        <button className="default" disabled={!changed} onClick={() => void saveAll()}>{tr`儲存`}</button>
        <button onClick={() => void exportOto()} disabled={changed} title={changed ? tr`請先儲存` : ''}>{tr`輸出 oto.ini…`}</button>
      </Buttons>
    </div>
  )
}
