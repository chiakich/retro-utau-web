import type { ReactNode } from 'react'
import { tr } from '../i18n'
import { create } from 'zustand'
import { TOUCH } from '../device'
import { decodeText } from '../core/encoding'
import { demoProject } from '../core/demo'
import { emptyProject, parseUst, serializeUst } from '../core/ust'
import type { Note, Project } from '../core/types'
import type { Voicebank } from '../core/voicebank'

export type Tool = 'select' | 'pencil' | 'pitch'

export interface View {
  /** Pixels per beat. */
  zoom: number
  rowH: number
  showPitch: boolean
  showEnvelope: boolean
  showRests: boolean
  showParams: boolean
  followPlayback: boolean
  /** Mode1 curves show through in grey under Mode2. */
  trace: boolean
  ripple: boolean
  /** Sound the pitch while editing. */
  keySound: boolean
  /** Grid in ticks. */
  snap: number
  insertLength: number
  /** Beats per bar. */
  beats: number
}

export interface Win {
  id: number
  title: string
  icon?: string
  body: ReactNode
  width?: number
  modal?: boolean
  className?: string
  resizable?: { w: number; h: number }
  single?: string
  x: number
  y: number
  z: number
}

interface State {
  project: Project
  past: Project[]
  future: Project[]
  savedAs?: { name: string; handle?: FileSystemFileHandle }
  dirty: boolean
  selection: Set<number>
  clipboard: Note[]
  bank?: Voicebank
  /** Bumped when the bank object changes in place. */
  bankRev: number
  tool: Tool
  view: View
  playing: boolean
  paused: boolean
  midi: boolean
  /** Keys played on a MIDI keyboard become notes. */
  midiRec: boolean
  mtc: boolean
  status: string
  wins: Win[]
  mainMinimized: boolean
  mainMaximized: boolean
}

const VIEW_KEY = 'retro-utau.view'
const UST_KEY = 'retro-utau.autosave'
const BANK_KEY = 'retro-utau.bank'

const DEFAULT_VIEW: View = {
  zoom: 80, rowH: 18, showPitch: true, showEnvelope: true, showRests: true, showParams: false,
  followPlayback: true, trace: false, ripple: false, keySound: true, snap: 120, insertLength: 480, beats: 4,
}

function read<T>(key: string, parse: (s: string) => T): T | undefined {
  try {
    const s = localStorage.getItem(key)
    return s === null ? undefined : parse(s)
  } catch {
    return undefined
  }
}

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private mode or a full quota: autosave is best effort.
  }
}

export const useStore = create<State>(() => ({
  project: read(UST_KEY, parseUst) ?? demoProject(),
  past: [],
  future: [],
  dirty: false,
  selection: new Set(),
  clipboard: [],
  bankRev: 0,
  // A finger that means to scroll should not leave notes behind.
  tool: TOUCH ? 'select' : 'pencil',
  view: { ...DEFAULT_VIEW, ...read(VIEW_KEY, JSON.parse) },
  playing: false,
  paused: false,
  midi: false,
  midiRec: false,
  mtc: false,
  status: tr`就緒`,
  wins: [],
  mainMinimized: false,
  mainMaximized: true,
}))

export const get = useStore.getState
export const set = useStore.setState

let saveTimer: ReturnType<typeof setTimeout> | undefined
useStore.subscribe((s, prev) => {
  if (s.view !== prev.view) write(VIEW_KEY, JSON.stringify(s.view))
  if (s.project !== prev.project) {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => write(UST_KEY, serializeUst(get().project)), 400)
  }
})
window.addEventListener('pagehide', () => write(UST_KEY, serializeUst(get().project)))

export const lastBankId = () => read(BANK_KEY, (s) => s)
export function setBank(bank: Voicebank | undefined) {
  set((s) => ({ bank, bankRev: s.bankRev + 1 }))
  write(BANK_KEY, bank?.id ?? '')
}

const HISTORY = 200

export function commit(next: Project) {
  const { project, past } = get()
  if (next === project) return
  set({ project: next, past: [...past.slice(-HISTORY + 1), project], future: [], dirty: true })
}

export function commitNotes(notes: Note[]) {
  const { project } = get()
  if (notes !== project.notes) commit({ ...project, notes })
}

export function editNotes(ids: Set<number>, fn: (n: Note, i: number) => Note) {
  commitNotes(get().project.notes.map((n, i) => (ids.has(n.id) ? fn(n, i) : n)))
}

export function undo() {
  const { past, project, future } = get()
  const prev = past.at(-1)
  if (prev) set({ project: prev, past: past.slice(0, -1), future: [project, ...future], dirty: true })
}

export function redo() {
  const { past, project, future } = get()
  if (future[0]) set({ project: future[0], past: [...past, project], future: future.slice(1), dirty: true })
}

export function openProject(project: Project, savedAs?: State['savedAs']) {
  set({ project, savedAs, past: [], future: [], dirty: false, selection: new Set() })
}

export const newProject = () => openProject({ ...emptyProject(), notes: [] })
export const setView = (v: Partial<View>) => set((s) => ({ view: { ...s.view, ...v } }))
export const select = (ids: Iterable<number>) => set({ selection: new Set(ids) })
export const setStatus = (status: string) => set({ status })
export const textOf = async (f: Blob) => decodeText(new Uint8Array(await f.arrayBuffer()))

let nextWin = 1
let topZ = 10

export function openWin(w: Omit<Win, 'id' | 'x' | 'y' | 'z'>): number {
  const { wins } = get()
  const same = w.single && wins.find((x) => x.single === w.single)
  if (same) {
    focusWin(same.id)
    return same.id
  }
  const id = nextWin++
  const width = w.resizable?.w ?? w.width ?? 320
  const cascade = (wins.length % 6) * 22
  const x = Math.max(4, Math.min(innerWidth - width - 4, Math.round((innerWidth - width) / 2) + cascade))
  const y = Math.max(4, Math.round(innerHeight * (w.resizable ? 0.08 : 0.18)) + cascade)
  set({ wins: [...wins, { ...w, id, x, y, z: ++topZ }] })
  return id
}

export const closeWin = (id: number) => set((s) => ({ wins: s.wins.filter((w) => w.id !== id) }))
export const focusWin = (id: number) => set((s) => ({ wins: s.wins.map((w) => (w.id === id ? { ...w, z: ++topZ } : w)) }))
export const moveWin = (id: number, x: number, y: number) => set((s) => ({ wins: s.wins.map((w) => (w.id === id ? { ...w, x, y } : w)) }))
