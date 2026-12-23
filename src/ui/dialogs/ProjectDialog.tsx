import { tr } from '../../i18n'
import { useState } from 'react'
import { commit, get, useStore } from '../../state/store'
import { showBanks } from '../actions'
import { Buttons, Check, Field, Num } from '../widgets'
import { closeTop } from './common'

export function ProjectDialog() {
  const [p, setP] = useState(() => { const { name, tempo, flags, mode2 } = get().project; return { name, tempo, flags, mode2 } })
  const bank = useStore((s) => s.bank)
  return (
    <>
      <fieldset>
        <legend>{tr`專案`}</legend>
        <Field label={tr`專案名稱`}><input type="text" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} style={{ width: 220 }} /></Field>
        <Field label={tr`速度`}><Num value={p.tempo} min={10} max={512} onChange={(v) => setP({ ...p, tempo: v ?? 120 })} /><span className="unit">BPM</span></Field>
        <Check label={tr`Mode2（音高控制點）`} checked={p.mode2} onChange={(mode2) => setP({ ...p, mode2 })} />
      </fieldset>
      <fieldset>
        <legend>{tr`算繪`}</legend>
        <Field label={tr`音源`}><input type="text" readOnly value={bank?.info.name ?? tr`（未選擇）`} style={{ width: 150 }} /><button className="small" type="button" onClick={showBanks}>{tr`變更…`}</button></Field>
        <Field label="Tool1 (append)"><input type="text" readOnly value={tr`內建 wavtool`} style={{ width: 220 }} /></Field>
        <Field label="Tool2 (resample)"><input type="text" readOnly value="retrores.wasm" style={{ width: 220 }} /></Field>
        <Field label="Flags"><input type="text" value={p.flags} onChange={(e) => setP({ ...p, flags: e.target.value })} style={{ width: 220 }} placeholder={tr`套用到所有音符`} /></Field>
      </fieldset>
      <Buttons>
        <button className="default" onClick={() => { commit({ ...get().project, ...p, flags: p.flags.trim() }); closeTop() }}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
