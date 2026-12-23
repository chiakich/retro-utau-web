import { tr } from '../../i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteBank, type BankMeta } from '../../state/storage'
import { get, setBank, setStatus, textOf, useStore } from '../../state/store'
import { addBankFolder, addBankZip, showReadme } from '../actions'
import { allBanks, downloadBank, isBuiltin, useBank as openBank } from '../files'
import { Buttons, msgBox } from '../widgets'
import { closeTop } from './common'

const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1000)} KB`)

export function BankManager() {
  const [banks, setBanks] = useState<BankMeta[]>([])
  const [at, setAt] = useState<string>()
  const current = useStore((s) => s.bank?.id)
  const refresh = useCallback(() => void allBanks().then(setBanks, () => setBanks([])), [])
  useEffect(() => {
    refresh()
    window.addEventListener('banks:changed', refresh)
    return () => window.removeEventListener('banks:changed', refresh)
  }, [refresh])
  const [loading, setLoading] = useState('')
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => abort.current?.abort(), [])
  const download = async (b: BankMeta) => {
    const ctl = (abort.current = new AbortController())
    setLoading('0%')
    try {
      await downloadBank(b.id, ctl.signal, (done, total) => setLoading(`${Math.floor((done / total) * 100)}%`))
      setStatus(tr`已下載 ${b.name}，沒有網路也能用`)
      // The bank in use still points at the network.
      if (get().bank?.id === b.id) await openBank(b.id, b.name)
    } catch (e) {
      if (!ctl.signal.aborted) void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
      ctl.abort()
    }
    abort.current = undefined
    setLoading('')
    refresh()
  }
  const sel = banks.find((b) => b.id === (at ?? current))
  const shipped = !!sel && isBuiltin(sel.id)
  const choose = async (b: BankMeta) => {
    try {
      await openBank(b.id, b.name)
    } catch (e) {
      void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
  }
  return (
    <>
      <p>{tr`內建音源的取樣用到才會下載。自己加入的音源只存在這個瀏覽器裡，不會上傳；也可以直接把資料夾或 zip 拖進視窗。`}</p>
      <div className="sunken-panel" style={{ height: 160 }}>
        <table className="interactive" style={{ width: '100%' }}>
          <thead><tr><th>{tr`音源`}</th><th>{tr`檔案`}</th><th>{tr`大小`}</th><th>{tr`狀態`}</th></tr></thead>
          <tbody>
            {banks.map((b) => (
              <tr key={b.id} className={b.id === sel?.id ? 'highlighted' : ''} onClick={() => setAt(b.id)} onDoubleClick={() => void choose(b)}>
                <td>{b.name}</td><td>{b.files}</td><td>{size(b.bytes)}</td><td>{[isBuiltin(b.id) && tr`內建`, b.id === current && tr`使用中`, b.offline && tr`可離線`].filter(Boolean).join('・')}</td>
              </tr>
            ))}
            {!banks.length && <tr><td colSpan={4}>{tr`還沒有音源。請用下面的按鈕安裝。`}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="field-row">
        <button onClick={() => void addBankFolder()}>{tr`加入資料夾…`}</button>
        <button onClick={() => void addBankZip()}>{tr`加入 zip…`}</button>
        {shipped && !sel.offline && <button title={tr`先下載所有取樣，沒有網路時也能用`} onClick={() => (loading ? abort.current?.abort() : void download(sel))}>{loading ? tr`停止下載 ${loading}` : tr`全部下載`}</button>}
        <button disabled={!current} onClick={showReadme}>{tr`資訊…`}</button>
        <button
          disabled={!sel}
          onClick={async () => {
            if (!sel) return
            const text = shipped
              ? tr`要清除「${sel.name}」已下載的取樣，並還原成原本的原音設定嗎？`
              : tr`要從瀏覽器移除「${sel.name}」嗎？在這裡改過的原音設定也會一起刪除。`
            if ((await msgBox(text, { icon: 'question', buttons: [shipped ? tr`還原` : tr`移除`, tr`取消`] })) !== 0) return
            await deleteBank(sel.id)
            if (get().bank?.id === sel.id) {
              if (shipped) await choose(sel)
              else setBank(undefined)
            }
            setAt(undefined)
            refresh()
          }}
        >{shipped ? tr`還原…` : tr`移除…`}</button>
      </div>
      <Buttons>
        <button className="default" disabled={!sel} onClick={async () => { if (sel) { if (sel.id !== current) await choose(sel); closeTop() } }}>{tr`使用`}</button>
        <button onClick={closeTop}>{tr`關閉`}</button>
      </Buttons>
    </>
  )
}

export function useImage(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) return setUrl(undefined)
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

export function ReadmeBody() {
  const bank = useStore((s) => s.bank)
  const img = useImage(bank?.image)
  const [terms, setTerms] = useState<string>()
  if (!bank) return <p>{tr`還沒有選擇音源。`}</p>
  const { name, author, web, version } = bank.info
  const link = web && /^https?:\/\//.test(web)
  return (
    <div className="readme">
      <div className="field-row">
        {img && <img src={img} width={100} height={100} alt="" />}
        <div>
          <p><b>{name}</b>{version && ` v${version}`}</p>
          {author && <p>{tr`作者：${author}`}</p>}
          {web && <p>{link ? <a href={web} target="_blank" rel="noreferrer">{web}</a> : web}</p>}
          <p>{tr`${bank.otos.length} 個原音`}</p>
        </div>
      </div>
      <pre>{terms ?? (bank.readme || tr`（沒有 readme.txt）`)}</pre>
      {bank.file('terms.txt') && (
        <Buttons>
          <button onClick={async () => { const b = await bank.read('terms.txt'); setTerms(terms === undefined && b ? await textOf(b) : undefined) }}>{terms === undefined ? tr`使用規約` : tr`說明`}</button>
        </Buttons>
      )}
    </div>
  )
}
