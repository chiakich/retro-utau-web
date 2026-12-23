import { tr } from '../../i18n'
import { useState } from 'react'
import { FACTORY, isFactoryEnvelope } from '../../core/defaults'
import { DEFAULT_ENVELOPE, type Envelope } from '../../core/types'
import { defaults, saveDefaults } from '../../state/defaults'
import { setStatus } from '../../state/store'
import { Buttons, Check, Field, Num, Tabs } from '../widgets'
import { closeTop } from './common'
import { EnvelopeEditor } from './EnvelopeDialog'
import { FlagFields } from './NoteDialog'
import { PitchFields, PitchPlot, VibratoFields } from './PitchDialog'

/** Length of the note the graphs are drawn for. */
const SAMPLE_MS = 600

export function DefaultsDialog() {
  const [d, setD] = useState(defaults)
  const [env, setEnv] = useState<Envelope>(d.envelope ?? DEFAULT_ENVELOPE)
  const save = () => {
    saveDefaults({ ...d, flags: d.flags?.trim(), envelope: isFactoryEnvelope(env) ? undefined : env })
    setStatus(tr`已儲存音符預設值`)
    closeTop()
  }
  return (
    <>
      <p>{tr`新加入的音符會套用這些值，已經有的音符不變。`}</p>
      <Tabs
        tabs={[
          {
            label: tr`發聲`,
            body: (
              <>
                <Field label={tr`音量`}><Num value={d.intensity} min={0} max={200} placeholder="100" onChange={(intensity) => setD({ ...d, intensity })} /><span className="unit">%</span></Field>
                <Field label={tr`移調殘留`}><Num value={d.modulation} min={-200} max={200} placeholder="100" onChange={(modulation) => setD({ ...d, modulation })} /><span className="unit">%</span></Field>
                <FlagFields flags={d.flags ?? ''} onChange={(flags) => setD({ ...d, flags })} />
              </>
            ),
          },
          {
            label: tr`包絡線`,
            body: (
              <>
                <EnvelopeEditor env={env} setEnv={setEnv} length={SAMPLE_MS} />
                <div className="field-row"><button onClick={() => setEnv(DEFAULT_ENVELOPE)}>{tr`重設`}</button><span className="hint">{tr`工具列的 RESET 也會還原成這個包絡線`}</span></div>
              </>
            ),
          },
          {
            label: tr`音高 (Mode2)`,
            body: (
              <>
                <PitchPlot pitch={d.pitch} dur={SAMPLE_MS} />
                <Check label={tr`新音符自動加上音高曲線`} checked={d.autoPitch} onChange={(autoPitch) => setD({ ...d, autoPitch })} />
                <PitchFields pitch={d.pitch} setPitch={(pitch) => setD({ ...d, pitch })} />
              </>
            ),
          },
          {
            label: tr`顫音`,
            body: (
              <>
                <PitchPlot vib={d.vibrato} dur={SAMPLE_MS} />
                <VibratoFields vib={d.vibrato} setVib={(vibrato) => setD({ ...d, vibrato })} />
              </>
            ),
          },
        ]}
      />
      <Buttons>
        <button onClick={() => { setD({ ...FACTORY, intensity: undefined, flags: undefined }); setEnv(DEFAULT_ENVELOPE) }}>{tr`全部還原`}</button>
        <button className="default" onClick={save}>{tr`確定`}</button>
        <button onClick={closeTop}>{tr`取消`}</button>
      </Buttons>
    </>
  )
}
