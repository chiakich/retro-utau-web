import { noteEntries, noteFromEntries } from './ust'
import type { Note, Project } from './types'

export interface PluginOption {
  key: string
  type: 'number' | 'text' | 'check'
  value: number | string | boolean
  label: string
}

/** A note as a plugin sees it: the keys of a UST section. */
export type PluginNote = Record<string, string | number>

export interface PluginInput {
  notes: PluginNote[]
  prev?: PluginNote
  next?: PluginNote
  setting: { Tempo: number; ProjectName: string; Mode2: boolean; VoiceName: string }
  options: Record<string, number | string | boolean>
}

/** Reads the `// @name` and `// @option key type default label` lines. */
export function parsePlugin(source: string): { name: string; options: PluginOption[] } {
  const name = /^\s*\/\/\s*@name\s+(.+?)\s*$/m.exec(source)?.[1] ?? ''
  const options = [...source.matchAll(/^\s*\/\/\s*@option\s+(\w+)\s+(number|text|check)\s+("[^"]*"|\S+)[ \t]*(.*?)\s*$/gm)].map(([, key, type, raw, label]): PluginOption => {
    const text = raw.replace(/^"|"$/g, '')
    const value = type === 'number' ? Number(text) || 0 : type === 'check' ? text === 'true' : text
    return { key, type: type as PluginOption['type'], value, label: label || key }
  })
  return { name, options }
}

const TEXT = new Set(['Lyric', 'Flags', 'Label'])

export const toPluginNote = (n: Note): PluginNote =>
  Object.fromEntries(noteEntries(n).map(([k, v]) => [k, !TEXT.has(k) && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v]))

function fromPluginNote(o: unknown, i: number): Note {
  if (!o || typeof o !== 'object') throw new Error(`notes[${i}]: ${String(o)}`)
  const entries = Object.entries(o as Record<string, unknown>)
    .filter(([k, v]) => /^[^\s=[][^=\r\n]*$/.test(k) && v !== undefined && v !== null)
    // A line break would start a new entry in the saved UST.
    .map(([k, v]): [string, string] => [k, String(v).replace(/[\r\n]+/g, ' ')])
  const n = noteFromEntries(entries)
  return { ...n, tone: Math.max(24, Math.min(107, n.tone)) }
}

/** Like UTAU, a plugin gets the stretch from the first to the last selected note, or everything. */
export function pluginRange(notes: Note[], ids: Set<number>): [number, number] {
  const at = notes.flatMap((n, i) => (ids.has(n.id) ? [i] : []))
  return at.length ? [at[0], at.at(-1)! + 1] : [0, notes.length]
}

export function pluginInput(p: Project, [from, to]: [number, number], voice: string, options: PluginInput['options']): PluginInput {
  const edge = (i: number) => (p.notes[i] ? toPluginNote(p.notes[i]) : undefined)
  return {
    notes: p.notes.slice(from, to).map(toPluginNote), prev: edge(from - 1), next: edge(to),
    setting: { Tempo: p.tempo, ProjectName: p.name, Mode2: p.mode2, VoiceName: voice }, options,
  }
}

/** Puts back what the plugin returned; more or fewer notes than before are fine. */
export function pluginResult(p: Project, [from, to]: [number, number], out: unknown): { notes: Note[]; changed: Note[] } {
  if (!Array.isArray(out)) throw new TypeError('main() → notes[]')
  const changed = out.map(fromPluginNote)
  return { notes: [...p.notes.slice(0, from), ...changed, ...p.notes.slice(to)], changed }
}
