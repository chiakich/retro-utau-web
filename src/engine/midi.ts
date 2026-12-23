import { MtcReader } from '../core/mtc'
import { options } from '../state/options'
import { setClock } from './player'

let access: MIDIAccess | undefined
let onNote: ((tone: number) => void) | undefined
const mtc = new MtcReader()

function receive(e: MIDIMessageEvent) {
  const m = e.data
  if (!m) return
  if ((m[0] & 0xf0) === 0x90 && m[2] > 0) return onNote?.(m[1])
  const ms = mtc.read(m)
  if (ms !== undefined) setClock(ms)
}

const chosen = (i: MIDIInput) => !options().midiIn || i.name === options().midiIn
const names = () => [...(access?.inputs.values() ?? [])].map((i) => i.name ?? 'MIDI')
export const midiInputs = names

/** Attaches to the chosen input, or to all of them. */
export const listen = () => access?.inputs.forEach((i) => { i.onmidimessage = chosen(i) ? receive : null })

/** Listens to every MIDI input, also ones plugged in later; returns their names. */
export async function connectMidi(note: (tone: number) => void): Promise<string[]> {
  if (!navigator.requestMIDIAccess) throw new DOMException('Web MIDI', 'NotSupportedError')
  onNote = note
  access ??= await navigator.requestMIDIAccess()
  access.onstatechange = listen
  listen()
  return names()
}

export function disconnectMidi() {
  if (!access) return
  access.onstatechange = null
  access.inputs.forEach((i) => { i.onmidimessage = null })
  access = undefined
}
