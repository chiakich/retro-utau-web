import { tr } from '../../i18n'
import { useEffect, useRef, useState } from 'react'
import { frqNameOf, type Voicebank } from '../../core/voicebank'
import { analysePitch, clearRenderCache } from '../../engine/session'
import { makeTables } from '../../engine/tables'
import { options } from '../../state/options'
import { saveBankFile } from '../../state/storage'
import { get, set, setStatus } from '../../state/store'
import { Buttons, msgBox } from '../widgets'
import { closeTop } from './common'

export function TablesDialog({ bank }: { bank: Voicebank }) {
  const samples = bank.samples()
  const missing = samples.filter((p) => !bank.file(frqNameOf(p)))
  const [redo, setRedo] = useState(false)
  const [at, setAt] = useState<{ done: number; total: number; path: string }>()
  const [note, setNote] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abort.current?.abort(), [])

  const paths = redo ? samples : missing
  const remote = paths.some((p) => !bank.file(p)?.blob)

  const run = async () => {
    const old = redo ? samples.length - missing.length : 0
    if (old && (await msgBox(tr`要重新分析全部 ${paths.length} 個取樣嗎？現有的 ${old} 個頻率表會被覆蓋，包括手動改過的，而且無法復原。`, { icon: 'warn', buttons: [tr`重新分析`, tr`取消`] })) !== 0) return
    const ctl = (abort.current = new AbortController())
    let made = 0
    setFailed([])
    setNote('')
    setAt({ done: 0, total: paths.length, path: '' })
    try {
      const bad = await makeTables(bank, paths, {
        analyse: analysePitch,
        save: async (f) => { await saveBankFile(bank.id, f); made++ },
        width: options().workers,
        signal: ctl.signal,
        progress: (done, path) => setAt({ done, total: paths.length, path }),
      })
      setFailed(bad)
      setNote(bad.length ? tr`已產生 ${made} 個頻率表，${bad.length} 個取樣無法分析：` : tr`已產生 ${made} 個頻率表`)
    } catch (e) {
      if (ctl.signal.aborted) setNote(tr`已停止，完成的 ${made} 個頻率表會保留`)
      else void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
    abort.current = undefined
    setAt(undefined)
    if (!made) return
    setStatus(tr`已產生 ${made} 個頻率表`)
    // Renders are kept by sample name, which does not tell that its table has changed.
    if (old) clearRenderCache()
    set({ bankRev: get().bankRev + 1 })
  }

  return (
    <>
      <p>{tr`頻率表記錄取樣每一刻的音高，算繪時要用。先全部產生好，第一次算繪就不用等分析。`}</p>
      <fieldset disabled={!!at}>
        <legend>{bank.info.name}</legend>
        <div className="field-row">
          <input type="radio" id="tables-missing" checked={!redo} onChange={() => setRedo(false)} />
          <label htmlFor="tables-missing">{tr`只產生還沒有的（${missing.length} 個）`}</label>
        </div>
        <div className="field-row">
          <input type="radio" id="tables-all" checked={redo} onChange={() => setRedo(true)} />
          <label htmlFor="tables-all">{tr`全部重新分析（${samples.length} 個）`}</label>
        </div>
      </fieldset>
      <div className="progress-indicator segmented" role="progressbar" aria-valuenow={at?.done ?? 0} aria-valuemax={at?.total ?? paths.length} style={{ height: 24, margin: '8px 0' }}>
        <span className="progress-indicator-bar" style={{ width: `${at ? (at.done / Math.max(1, at.total)) * 100 : 0}%` }} />
      </div>
      <p className="hint">{at ? `${at.done}/${at.total}  ${at.path}` : note || (remote ? tr`還沒下載的取樣會先下載` : missing.length ? ' ' : tr`每個取樣都有頻率表了`)}</p>
      {failed.length > 0 && <div className="sunken-panel" style={{ maxHeight: 110, marginBottom: 8 }}><pre style={{ margin: 4 }}>{failed.join('\n')}</pre></div>}
      <Buttons>
        {at ? <button onClick={() => abort.current?.abort()}>{tr`停止`}</button> : <button className="default" disabled={!paths.length} onClick={() => void run()}>{tr`產生`}</button>}
        <button onClick={closeTop}>{tr`關閉`}</button>
      </Buttons>
    </>
  )
}
