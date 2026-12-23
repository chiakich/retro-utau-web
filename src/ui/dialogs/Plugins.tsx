import { tr } from '../../i18n'
import { useState } from 'react'
import { parsePlugin, type PluginInput } from '../../core/plugin'
import { removePlugin, savePlugin, usePlugins, type Plugin } from '../../state/plugins'
import { openWin } from '../../state/store'
import { addPluginFile, startPlugin } from '../actions'
import { Buttons, Check, Field, msgBox, Num } from '../widgets'
import { closeTop } from './common'

const TEMPLATE = [
  `// @name ${tr`我的外掛`}`,
  `// @option semitones number 12 ${tr`升降半音`}`,
  `// @option skipRest check true ${tr`略過休止符`}`,
  '',
  `// ${tr`notes 是選取的音符，欄位名稱和 UST 相同（Lyric、Length、NoteNum、PreUtterance、Flags…）。`}`,
  `// ${tr`另外還有 prev、next（選取範圍前後的音符）與 setting（Tempo、ProjectName、Mode2、VoiceName）。`}`,
  `// ${tr`回傳新的音符陣列：可以修改、增加或刪除。`}`,
  'function main({ notes, prev, next, setting, options }) {',
  '  return notes.map((note) => {',
  "    if (options.skipRest && note.Lyric === 'R') return note",
  '    return { ...note, NoteNum: note.NoteNum + options.semitones }',
  '  })',
  '}',
  '',
].join('\n')

export function PluginManager() {
  const list = usePlugins((s) => s.list)
  const [at, setAt] = useState<string>()
  const sel = list.find((p) => p.id === at) ?? list[0]
  return (
    <>
      <p>{tr`外掛是一個 .js 檔：收到選取的音符，改完再送回來。它在隔離的環境執行，不能上網，也讀不到其他資料。原版的 .exe 外掛不能在瀏覽器裡用。`}</p>
      <div className="sunken-panel" style={{ height: 130 }}>
        <table className="interactive" style={{ width: '100%' }}>
          <thead><tr><th>{tr`外掛`}</th><th>{tr`選項`}</th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} className={p === sel ? 'highlighted' : ''} onClick={() => setAt(p.id)} onDoubleClick={() => edit(p)}>
                <td>{p.name}</td><td>{parsePlugin(p.source).options.map((o) => o.label).join(tr`、`)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={2}>{tr`還沒有外掛。`}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="field-row">
        <button onClick={() => void addPluginFile()}>{tr`加入 .js 檔…`}</button>
        <button onClick={() => edit()}>{tr`新增…`}</button>
        <button disabled={!sel} onClick={() => edit(sel)}>{tr`編輯…`}</button>
        <button
          disabled={!sel}
          onClick={async () => { if ((await msgBox(tr`要移除外掛「${sel.name}」嗎？`, { icon: 'question', buttons: [tr`移除`, tr`取消`] })) === 0) removePlugin(sel.id) }}
        >{tr`移除…`}</button>
      </div>
      <Buttons>
        <button className="default" disabled={!sel} onClick={() => { closeTop(); void startPlugin(sel) }}>{tr`執行`}</button>
        <button onClick={closeTop}>{tr`關閉`}</button>
      </Buttons>
    </>
  )
}

const edit = (p?: Plugin) => openWin({ title: p ? tr`編輯外掛：${p.name}` : tr`新增外掛`, icon: 'props', resizable: { w: 600, h: 420 }, body: <PluginEditor plugin={p} /> })

function PluginEditor({ plugin }: { plugin?: Plugin }) {
  const [source, setSource] = useState(plugin?.source ?? TEMPLATE)
  const [id, setId] = useState(plugin?.id)
  const save = () => {
    try {
      const p = savePlugin(source, tr`未命名的外掛`, id ?? crypto.randomUUID())
      setId(p.id)
      return p
    } catch (e) {
      void msgBox(e instanceof Error ? e.message : String(e), { icon: 'error' })
    }
  }
  return (
    <div className="code">
      <textarea value={source} spellCheck={false} onChange={(e) => setSource(e.target.value)} data-autofocus />
      <Buttons>
        <button onClick={() => { const p = save(); if (p) void startPlugin(p) }}>{tr`儲存並執行`}</button>
        <button className="default" onClick={() => save() && closeTop()}>{tr`儲存`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </div>
  )
}

export function PluginOptions({ plugin, run }: { plugin: Plugin; run: (o: PluginInput['options']) => void }) {
  const { options } = parsePlugin(plugin.source)
  const [v, setV] = useState<PluginInput['options']>(() => Object.fromEntries(options.map((o) => [o.key, o.value])))
  const put = (k: string, x: number | string | boolean) => setV((o) => ({ ...o, [k]: x }))
  return (
    <>
      {options.map((o) =>
        o.type === 'check' ? <Check key={o.key} label={o.label} checked={v[o.key] === true} onChange={(x) => put(o.key, x)} /> : (
          <Field key={o.key} label={o.label} width={120}>
            {o.type === 'number' ? <Num value={Number(v[o.key])} onChange={(x) => put(o.key, x ?? 0)} />
              : <input type="text" value={String(v[o.key])} onChange={(e) => put(o.key, e.target.value)} style={{ flex: 1 }} />}
          </Field>
        ),
      )}
      <Buttons>
        <button className="default" onClick={() => { closeTop(); run(v) }}>{tr`執行`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
