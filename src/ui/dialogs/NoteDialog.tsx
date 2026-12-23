import { tr } from '../../i18n'
import { useState } from 'react'
import { parseToneName, toneName } from '../../core/pitch'
import type { Note } from '../../core/types'
import { clean } from '../../core/ust'
import { editNotes, get, useStore } from '../../state/store'
import { Buttons, Check, Field, msgBox, Num } from '../widgets'
import { closeTop, shared } from './common'

const NUMBERS = ['length', 'tempo', 'preutter', 'overlap', 'stp', 'velocity', 'intensity', 'modulation'] as const
type NumKey = (typeof NUMBERS)[number]

export function FlagFields({ flags, onChange }: { flags: string; onChange: (v: string) => void }) {
  const bre = /B(\d+(?:\.\d+)?)/.exec(flags)?.[1]
  return (
    <>
      <Field label="Flags"><input type="text" value={flags} onChange={(e) => onChange(e.target.value)} style={{ width: 160 }} placeholder={tr`例：g-5B40`} /></Field>
      <Field label="BRE">
        <Num value={bre === undefined ? undefined : Number(bre)} min={0} max={100} placeholder="50" onChange={(v) => onChange(flags.replace(/B\d+(?:\.\d+)?/, '') + (v === undefined ? '' : `B${v}`))} />
        <span className="unit">{tr`0–100，氣息量`}</span>
      </Field>
      <Check label={tr`不使用共振峰濾波（N）`} checked={flags.includes('N')} onChange={(on) => onChange(on ? `${flags}N` : flags.replaceAll('N', ''))} />
    </>
  )
}

export function NoteDialog({ ids }: { ids: number[] }) {
  const bank = useStore((s) => s.bank)
  const [notes] = useState(() => get().project.notes.filter((n) => ids.includes(n.id)))
  // Only touched fields are written, so mixed values survive.
  const [edits, setEdits] = useState<Partial<Record<NumKey, number | undefined>>>({})
  const [lyric, setLyric] = useState(shared(notes, (n) => n.lyric) ?? '')
  const [tone, setTone] = useState(() => { const t = shared(notes, (n) => n.tone); return t === undefined ? '' : toneName(t) })
  const [flags, setFlags] = useState(shared(notes, (n) => n.flags) ?? '')
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const touch = (k: string) => setTouched((s) => new Set(s).add(k))
  const oto = notes.length === 1 ? bank?.find(lyric, parseToneName(tone) ?? notes[0].tone) : undefined

  const apply = () => {
    const t = parseToneName(tone)
    if (touched.has('tone') && t === undefined) return void msgBox(tr`音高請寫成 C4、F#3 這種格式。`, { icon: 'warn' })
    editNotes(new Set(ids), (n) => {
      const next: Note = { ...n, ...edits, length: Math.max(1, Math.round(edits.length ?? n.length)) }
      if (touched.has('lyric')) next.lyric = lyric || 'R'
      if (touched.has('tone') && t !== undefined) next.tone = Math.max(24, Math.min(107, t))
      if (touched.has('flags')) next.flags = flags.trim() || undefined
      return clean(next)
    })
    return true
  }

  const num = (k: NumKey, label: string, unit: string, hint?: string | number) => (
    <Field label={label}>
      <Num value={k in edits ? edits[k] : shared(notes, (n) => n[k])} placeholder={hint === undefined ? '' : String(hint)} onChange={(v) => setEdits((e) => ({ ...e, [k]: v }))} />
      <span className="unit">{unit}</span>
      {k !== 'length' && <button type="button" className="small" title={tr`清除，改用預設值`} onClick={() => setEdits((e) => ({ ...e, [k]: undefined }))}>{tr`清除`}</button>}
    </Field>
  )

  return (
    <>
      <fieldset>
        <legend>{tr`音符`}</legend>
        <Field label={tr`歌詞`}><input type="text" value={lyric} onChange={(e) => { setLyric(e.target.value); touch('lyric') }} style={{ width: 120 }} /></Field>
        <Field label={tr`音高`}><input type="text" value={tone} onChange={(e) => { setTone(e.target.value); touch('tone') }} style={{ width: 64 }} /></Field>
        {num('length', tr`長度`, tr`tick（四分音符 = 480）`)}
        {num('tempo', tr`速度`, tr`BPM，從這裡開始`)}
      </fieldset>
      <fieldset>
        <legend>{tr`發聲`}</legend>
        {num('preutter', tr`先行發聲`, 'ms', oto?.preutter)}
        {num('overlap', tr`重疊`, 'ms', oto?.overlap)}
        {num('stp', 'STP', 'ms', 0)}
        {num('velocity', tr`子音速度`, '', 100)}
        {num('intensity', tr`音量`, '%', 100)}
        {num('modulation', tr`移調殘留`, '%', 100)}
        <FlagFields flags={flags} onChange={(v) => { setFlags(v); touch('flags') }} />
      </fieldset>
      <Buttons>
        <button className="default" onClick={() => apply() && closeTop()}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
        <button onClick={apply}>{tr`套用`}</button>
      </Buttons>
    </>
  )
}
