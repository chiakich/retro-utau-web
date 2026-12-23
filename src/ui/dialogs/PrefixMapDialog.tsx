import { tr } from '../../i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toneName } from '../../core/pitch'
import type { Affix, Voicebank } from '../../core/voicebank'
import { isRest } from '../../core/types'
import { saveBankFile } from '../../state/storage'
import { get, set, setStatus } from '../../state/store'
import { pickSave } from '../files'
import { Buttons, Field, msgBox } from '../widgets'
import { closeTop } from './common'

const TONES = Array.from({ length: 84 }, (_, i) => 107 - i)

export function PrefixMapDialog({ bank }: { bank: Voicebank }) {
  const [map, setMap] = useState(() => new Map(bank.prefixMap))
  const [sel, setSel] = useState<[number, number]>([60, 60])
  const [affix, setAffix] = useState<Affix>(() => bank.prefixMap.get(60) ?? { prefix: '', suffix: '' })
  const [lyric, setLyric] = useState(() => { const n = get().project.notes.find((x) => !isRest(x) && x.lyric); return n?.lyric.replace(/^\?/, '') ?? 'あ' })
  const row = useRef<HTMLTableRowElement>(null)
  const dragging = useRef(false)
  useEffect(() => { void row.current?.scrollIntoView({ block: 'center' }) }, [])

  const [lo, hi] = [Math.min(...sel), Math.max(...sel)]
  const pick = (tone: number, extend: boolean) => {
    setSel(([a]) => [extend ? a : tone, tone])
    if (!extend) setAffix(map.get(tone) ?? { prefix: '', suffix: '' })
  }
  const put = (a: Affix) => {
    setMap((m) => {
      const next = new Map(m)
      for (let t = lo; t <= hi; t++) next.set(t, a)
      return next
    })
    setAffix(a)
  }
  const aliases = useMemo(() => new Set(bank.otos.flatMap((o) => [o.alias, o.file.replace(/\.wav$/i, '')])), [bank])
  const wanted = (tone: number) => { const a = map.get(tone); return `${a?.prefix ?? ''}${lyric}${a?.suffix ?? ''}` }

  const store = async () => {
    bank.prefixMap = map
    const f = bank.prefixMapFile()
    bank.setFile(f.path, f.blob)
    set({ bankRev: get().bankRev + 1 })
    try {
      await saveBankFile(bank.id, f)
      setStatus(tr`已儲存 prefix.map`)
      closeTop()
    } catch (e) {
      void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
  }
  const exportMap = async () => {
    const target = await pickSave('prefix.map', 'prefix.map', 'text/plain', '.map')
    if (!target) return
    const old = bank.prefixMap
    bank.prefixMap = map
    const { blob } = bank.prefixMapFile()
    bank.prefixMap = old
    await target.write(blob)
  }

  return (
    <>
      <p>{tr`每個音高要用哪一組取樣：查音源時，歌詞前後會加上這裡的字。拖曳或按住 Shift 可以一次選多個音高。`}</p>
      <div className="sunken-panel" style={{ height: 220 }} onPointerUp={() => (dragging.current = false)} onPointerLeave={() => (dragging.current = false)}>
        <table className="interactive" style={{ width: '100%', userSelect: 'none' }}>
          <thead><tr><th>{tr`音高`}</th><th>{tr`前綴`}</th><th>{tr`後綴`}</th><th>{tr`實際使用`}</th></tr></thead>
          <tbody>
            {TONES.map((t) => {
              const a = map.get(t)
              const want = wanted(t)
              const hit = aliases.has(want)
              return (
                <tr
                  key={t} ref={t === 66 ? row : undefined} className={t >= lo && t <= hi ? 'highlighted' : ''}
                  onPointerDown={(e) => { pick(t, e.shiftKey); dragging.current = true }}
                  onPointerEnter={() => dragging.current && pick(t, true)}
                >
                  <td>{toneName(t)}</td><td>{a?.prefix}</td><td>{a?.suffix}</td><td>{hit ? want : aliases.has(lyric) ? tr`${lyric}（沒有 ${want}）` : tr`沒有 ${want}`}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="field-row">
        <span>{lo === hi ? toneName(lo) : `${toneName(lo)} – ${toneName(hi)}`}</span>
      </div>
      <div className="field-row affix">
        <Field label={tr`前綴`} width={28}><input type="text" value={affix.prefix} onChange={(e) => setAffix({ ...affix, prefix: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.stopPropagation(), put(affix))} /></Field>
        <Field label={tr`後綴`} width={28}><input type="text" value={affix.suffix} onChange={(e) => setAffix({ ...affix, suffix: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.stopPropagation(), put(affix))} /></Field>
        <button onClick={() => put(affix)}>{tr`設定`}</button>
        <button onClick={() => put({ prefix: '', suffix: '' })}>{tr`清除`}</button>
      </div>
      <Field label={tr`試查歌詞`}><input type="text" value={lyric} onChange={(e) => setLyric(e.target.value)} style={{ width: 90 }} /></Field>
      <Buttons>
        <button onClick={() => void exportMap()}>{tr`輸出 prefix.map…`}</button>
        <button className="default" onClick={() => void store()}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
