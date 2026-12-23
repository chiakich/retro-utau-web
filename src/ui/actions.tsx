import { cloneNotes, deleteNotes, insertAt, joinNotes, quantize, totalTicks } from '../core/edit'
import { demoProject } from '../core/demo'
import { bareLyric, kataToHira, romajiToHira, splitLyrics, toVcv } from '../core/lyrics'
import { bakeMode2 } from '../core/mode1'
import { parsePlugin, pluginInput, pluginRange, pluginResult, type PluginInput } from '../core/plugin'
import { lang, switchLang, tr, type Lang } from '../i18n'
import type { BankFile } from '../core/voicebank'
import { parseMidi } from '../core/midi'
import { timeline } from '../core/pitch'
import { appendProject, dropRests, excerpt } from '../core/song'
import { alignPhases } from '../core/phase'
import { acceptFit, crossfade, layout } from '../core/timing'
import { withDefaults } from '../core/defaults'
import { isRest, newId, type Note } from '../core/types'
import { encodeUst, parseUst } from '../core/ust'
import type { Rendered } from '../core/render'
import { encodeWav } from '../core/wav'
import { connectMidi, disconnectMidi } from '../engine/midi'
import { audio, beep, pause, play, stop, type PlayOptions } from '../engine/player'
import { runPlugin } from '../engine/plugin'
import { clearRenderCache, renderParts, renderRange } from '../engine/session'
import { defaults } from '../state/defaults'
import { options } from '../state/options'
import { forgetRecent, remember, reopen, useRecent, type Recent } from '../state/recent'
import { loadTrack, removeTrack, restoreTrack, track, updateTrack } from '../state/track'
import { savePlugin, usePlugins, type Plugin } from '../state/plugins'
import { commit, lastBankId, commitNotes, editNotes, get, newProject, openProject, openWin, redo, select, set, setBank, setStatus, setView, undo } from '../state/store'
import { openConsole, renderLog } from './Console'
import { AboutBody, HelpBody } from './dialogs/About'
import { BankManager, ReadmeBody } from './dialogs/BankManager'
import { EnvelopeDialog } from './dialogs/EnvelopeDialog'
import { LyricsDialog } from './dialogs/LyricsDialog'
import { MidiDialog } from './dialogs/MidiDialog'
import { NoteDialog } from './dialogs/NoteDialog'
import { OtoEditor } from './dialogs/OtoEditor'
import { PitchDialog } from './dialogs/PitchDialog'
import { DefaultsDialog } from './dialogs/DefaultsDialog'
import { OptionsDialog } from './dialogs/OptionsDialog'
import { TrackDialog } from './dialogs/TrackDialog'
import { PrefixMapDialog } from './dialogs/PrefixMapDialog'
import { TablesDialog } from './dialogs/TablesDialog'
import { PluginManager, PluginOptions } from './dialogs/Plugins'
import { ProjectDialog } from './dialogs/ProjectDialog'
import { allBanks, installBank, installFolder, installZip, pickFiles, pickSave, pickUst, targetFor, useBank, type SaveTarget } from './files'
import { askNumber, askText, msgBox, type MenuItem } from './widgets'

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const key = (k: string) => (isMac ? `⌘${k}` : `Ctrl+${k}`)
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const fail = (title: string, e: unknown) => void msgBox(errorText(e), { title, icon: 'error' })

/* files */

async function mayDiscard() {
  if (!get().dirty) return true
  const { project } = get()
  const r = await msgBox(tr`「${project.name}」的變更還沒存檔。要先儲存嗎？`, { icon: 'warn', buttons: [tr`是(Y)`, tr`否(N)`, tr`取消`] })
  return r === 0 ? save() : r === 1
}

export async function fileNew() {
  if (!(await mayDiscard())) return
  removeTrack()
  newProject()
}

export async function fileDemo() {
  if (!(await mayDiscard())) return
  removeTrack()
  openProject(demoProject())
}

export async function openUstFile(f: Blob, name: string, handle?: FileSystemFileHandle) {
  try {
    const bytes = new Uint8Array(await f.arrayBuffer())
    const project = parseUst(bytes)
    // The backing track belonged to the song before.
    removeTrack()
    openProject(project, { name, handle })
    void remember({ name, bytes, handle })
    setStatus(tr`已開啟 ${name}（${project.notes.length} 個音符）`)
  } catch (e) {
    fail(tr`開啟檔案`, e)
  }
}

export async function fileOpen() {
  const f = await pickUst()
  if (f && (await mayDiscard())) await openUstFile(f.file, f.file.name, f.handle)
}

async function openRecent(r: Recent) {
  if (!(await mayDiscard())) return
  const { file, handle } = await reopen(r)
  await openUstFile(file, r.name, handle)
  if (r.handle && !handle) setStatus(tr`讀不到原本的 ${r.name}，開啟的是瀏覽器裡的副本`)
}

async function appendUst() {
  const f = await pickUst()
  if (!f) return
  try {
    const other = parseUst(new Uint8Array(await f.file.arrayBuffer()))
    const { project } = get()
    const next = appendProject(project, other)
    commit(next)
    const added = next.notes.slice(project.notes.length)
    select(added.map((n) => n.id))
    if (added.length) reveal(added[0].id)
    setStatus(tr`已在最後接上 ${f.file.name}（${added.length} 個音符）`)
  } catch (e) {
    fail(tr`附加 UST`, e)
  }
}

async function saveSelection() {
  const { project, selection } = get()
  const part = excerpt(project, selection)
  if (!part.notes.length) return void msgBox(tr`請先選取音符。`)
  const target = await pickSave(`${safeName(project.name)}-part.ust`, tr`UTAU 序列檔`, 'application/octet-stream', '.ust')
  if (!target) return
  try {
    const { bytes, encoding } = encodeUst(part)
    await target.write(new Blob([bytes]))
    setStatus(tr`已儲存 ${target.name}（${encoding}）`)
  } catch (e) {
    fail(tr`儲存檔案`, e)
  }
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_').trim() || 'untitled'

async function writeUst(target: SaveTarget) {
  const { bytes, encoding } = encodeUst(get().project)
  await target.write(new Blob([bytes]))
  set({ savedAs: { name: target.name, handle: target.handle }, dirty: false })
  void remember({ name: target.name, bytes, handle: target.handle })
  setStatus(tr`已儲存 ${target.name}（${encoding}）`)
}

export async function saveAs(): Promise<boolean> {
  const { project, savedAs } = get()
  const target = await pickSave(savedAs?.name ?? `${safeName(project.name)}.ust`, tr`UTAU 序列檔`, 'application/octet-stream', '.ust')
  if (!target) return false
  try {
    await writeUst(target)
    return true
  } catch (e) {
    fail(tr`儲存檔案`, e)
    return false
  }
}

export async function save(): Promise<boolean> {
  const handle = get().savedAs?.handle
  if (!handle) return saveAs()
  try {
    await writeUst(targetFor(handle))
    return true
  } catch (e) {
    fail(tr`儲存檔案`, e)
    return false
  }
}

export async function openMidiFile(f: Blob, name: string) {
  try {
    const song = parseMidi(new Uint8Array(await f.arrayBuffer()))
    if (!song.tracks.length) throw new Error(tr`這個 MIDI 裡沒有音符。`)
    openWin({ title: tr`匯入 MIDI`, width: 380, modal: true, body: <MidiDialog song={song} name={name.replace(/\.midi?$/i, '')} /> })
  } catch (e) {
    fail(tr`匯入 MIDI`, e)
  }
}

async function importMidi() {
  const [f] = await pickFiles('.mid,.midi')
  if (f && (await mayDiscard())) await openMidiFile(f, f.name)
}

/* backing track */

const AUDIO = /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac)$/i

async function addTrack(f: Blob, name: string) {
  setStatus(tr`正在讀取 ${name}…`)
  try {
    await loadTrack(f, name)
    setStatus(tr`已加入伴奏 ${name}，拖曳樂譜下方的波形可以對齊`)
  } catch {
    setStatus(tr`就緒`)
    void msgBox(tr`瀏覽器無法讀取這個音檔。請換成 WAV、MP3 或 M4A。`, { title: tr`伴奏音軌`, icon: 'error' })
  }
}

export async function loadBacking() {
  const [f] = await pickFiles('audio/*')
  if (f) await addTrack(f, f.name)
}

export const showTrack = () => openWin({ title: tr`伴奏音軌`, icon: 'speaker', single: 'track', width: 440, body: <TrackDialog /> })
export const restoreBacking = () => restoreTrack().catch(() => {})
export const trackMenu = (): MenuItem[] => [
  { label: tr`靜音`, checked: track()?.muted, run: () => updateTrack({ muted: !track()?.muted }) },
  { label: tr`移除伴奏`, run: removeTrack },
  '-',
  { label: tr`伴奏音軌…`, icon: 'speaker', run: showTrack },
]

/* voicebanks */

export async function installAndUse(work: () => Promise<{ id: string; info: { name: string } } | undefined>) {
  setStatus(tr`正在安裝音源…`)
  try {
    const bank = await work()
    if (bank) await useBank(bank.id, bank.info.name)
    else setStatus(tr`就緒`)
    window.dispatchEvent(new Event('banks:changed'))
  } catch (e) {
    setStatus(tr`就緒`)
    fail(tr`安裝音源`, e)
  }
}

export const addBankFolder = () => installAndUse(async () => {
  const files = await pickFiles('', true)
  return files.length ? installFolder(files) : undefined
})

export const addBankZip = () => installAndUse(async () => {
  const [f] = await pickFiles('.zip')
  return f && installZip(f)
})

export async function openDropped(files: BankFile[]) {
  const one = files.length === 1 ? files[0] : undefined
  const single = one?.blob && { path: one.path, blob: one.blob }
  if (single && /\.ust$/i.test(single.path)) return (await mayDiscard()) && openUstFile(single.blob, single.path)
  if (single && /\.midi?$/i.test(single.path)) return (await mayDiscard()) && openMidiFile(single.blob, single.path)
  if (single && AUDIO.test(single.path)) return addTrack(single.blob, single.path)
  if (single && /\.js$/i.test(single.path)) return installPlugin(single.blob, single.path)
  if (single && /\.zip$/i.test(single.path)) return installAndUse(() => installZip(single.blob as File))
  if (files.length) return installAndUse(() => installBank(files, files[0].path.split('/')[0]))
}

export async function restoreBank() {
  try {
    const banks = await allBanks()
    const b = banks.find((x) => x.id === lastBankId()) ?? banks[0]
    if (b) await useBank(b.id, b.name)
  } catch (e) {
    setBank(undefined)
    fail(tr`讀取音源`, e)
  }
}

export const showBanks = () => openWin({ title: tr`音源管理`, icon: 'voice', single: 'banks', width: 480, body: <BankManager /> })
export const showDefaults = () => openWin({ title: tr`音符預設值`, icon: 'props', single: 'defaults', width: 490, body: <DefaultsDialog /> })
export function showPrefixMap() {
  const { bank } = get()
  if (!bank) return void needBank()
  openWin({ title: tr`prefix.map：${bank.info.name}`, icon: 'voice', single: 'prefixmap', width: 440, modal: true, body: <PrefixMapDialog bank={bank} /> })
}
export function showTables() {
  const { bank } = get()
  if (!bank) return void needBank()
  openWin({ title: tr`產生頻率表`, icon: 'wav', single: 'tables', width: 400, modal: true, body: <TablesDialog bank={bank} /> })
}
export const showReadme = () => openWin({ title: tr`音源資訊`, icon: 'voice', single: 'readme', resizable: { w: 480, h: 360 }, body: <ReadmeBody /> })
export const showOto = async (lyric?: string) => {
  if (!get().bank) return needBank()
  openWin({ title: tr`原音設定`, icon: 'wav', single: 'oto', resizable: { w: Math.min(820, innerWidth - 20), h: Math.min(610, innerHeight - 70) }, body: <OtoEditor initial={lyric} /> })
}

async function needBank() {
  const r = await msgBox(tr`還沒有選擇音源。請先安裝一個 UTAU 音源（資料夾或 zip）。`, { icon: 'warn', buttons: [tr`安裝音源…`, tr`取消`] })
  if (r === 0) showBanks()
}

/* render and playback */

let abort: AbortController | undefined
let closeLog: (() => void) | undefined

async function render(from: number, to: number, output = 'temp.wav') {
  const { project, bank } = get()
  if (!bank) {
    await needBank()
    return undefined
  }
  abort?.abort()
  const ctl = (abort = new AbortController())
  let errors = 0
  const log = options().console ? renderLog(project, bank, from, to, output) : undefined
  const closeConsole = log ? openConsole(() => ctl.abort()) : () => {}
  const total = project.notes.slice(from, to).filter((n) => !isRest(n) && bank.find(n.lyric, n.tone)).length
  let done = 0
  closeLog = closeConsole
  let scrolled: Promise<void> | undefined
  try {
    const out = await renderRange(project, bank, from, to, {
      signal: ctl.signal,
      onNote: (job, info) => {
        if (info.error) errors++
        if (log) log.note(job, info)
        else setStatus(tr`算繪中… ${++done}/${total}`)
      },
    })
    scrolled = log?.end()
    return out
  } catch (e) {
    if (!ctl.signal.aborted) fail(tr`算繪`, e)
    else setStatus(tr`已中止算繪`)
    return undefined
  } finally {
    if (abort === ctl) abort = undefined
    // The text may still be scrolling; playback does not wait for it.
    if (scrolled) void scrolled.then(closeConsole)
    else closeConsole()
    if (errors) void msgBox(tr`有 ${errors} 個音符無法合成，已經略過。`, { title: tr`算繪`, icon: 'warn' })
  }
}

export function stopPlay() {
  abort?.abort()
  closeLog?.()
  stop()
}

/** Plays the selection, or everything when nothing is selected. */
export async function playNotes(mode: 'auto' | 'all' | 'from' = 'auto') {
  stopPlay()
  // Created inside the click, or the browser keeps it muted.
  audio()
  const { project, selection } = get()
  const idx = project.notes.flatMap((n, i) => (selection.has(n.id) ? [i] : []))
  const from = mode !== 'all' && idx.length ? idx[0] : 0
  const to = mode === 'auto' && idx.length ? idx.at(-1)! + 1 : project.notes.length
  const how = { fromStart: mode === 'all' || !idx.length, tail: mode !== 'auto' || !idx.length }
  if (track() && how.fromStart && project.notes.every(isRest)) return sound({ samples: new Float32Array(0), startMs: 0, ...how }, tr`播放中`)
  const missing = missingLyrics(from, to)
  const out = await render(from, to)
  if (!out) return
  if (!out.samples.length) return setStatus(tr`選取範圍內沒有可以發聲的音符`)
  const said = missing.length ? tr`播放中（音源沒有：${missing.slice(0, 8).join(tr`、`)}）` : tr`播放中`
  last = { ...out, ...how }
  sound(last, said)
}

interface Take extends Rendered {
  /** Begins with the intro of the backing track. */
  fromStart: boolean
  /** Goes on to the end of the backing track. */
  tail: boolean
}

/** What was rendered last, to hear again or keep. */
let last: Take | undefined

function sound(t: Take, said: string) {
  setStatus(said)
  set({ playing: true, paused: false })
  const b = track()
  const opts: PlayOptions = { gain: options().voiceGain, tail: t.tail, from: b && t.fromStart ? Math.min(0, t.startMs) : t.startMs, track: b && { ...b, gain: b.muted ? 0 : b.gain } }
  play(t.samples, t.startMs, () => {
    set({ playing: false, paused: false })
    if (get().status === said) setStatus(tr`就緒`)
  }, opts)
}

export function replay() {
  if (!last) return void msgBox(tr`還沒有播放過。`)
  stopPlay()
  sound(last, tr`重播中`)
}

async function saveLast() {
  if (!last) return
  const { samples } = last
  const target = await pickSave(`${safeName(get().project.name)}-part.wav`, tr`WAV 音訊`, 'audio/wav', '.wav')
  if (!target) return
  try {
    await target.write(new Blob([encodeWav(samples)], { type: 'audio/wav' }))
    setStatus(tr`已輸出 ${target.name}`)
  } catch (e) {
    fail(tr`輸出 WAV`, e)
  }
}

export const togglePause = () => {
  if (get().playing) set({ paused: pause() })
}

/** The play button: resumes a paused song. */
export const pressPlay = () => (get().paused ? togglePause() : void playNotes())

export const togglePlay = () => (get().playing || abort ? stopPlay() : void playNotes())

function missingLyrics(from: number, to: number) {
  const { project, bank } = get()
  return [...new Set(project.notes.slice(from, to).filter((n) => !isRest(n) && !bank?.find(n.lyric, n.tone)).map((n) => n.lyric))]
}

export async function exportWav() {
  if (!get().bank) return needBank()
  const { project } = get()
  const target = await pickSave(`${safeName(project.name)}.wav`, tr`WAV 音訊`, 'audio/wav', '.wav')
  if (!target) return
  const out = await render(0, project.notes.length, `${safeName(project.name)}.wav`)
  if (!out) return
  if (!out.samples.length) return void msgBox(tr`沒有可以輸出的聲音。`, { icon: 'warn' })
  // Keep bar 1 at 0:00 so the file lines up with a backing track.
  const lead = Math.round((out.startMs * 44100) / 1000)
  const whole = new Float32Array(Math.max(0, lead) + out.samples.length + Math.min(0, lead))
  whole.set(lead < 0 ? out.samples.subarray(-lead) : out.samples, Math.max(0, lead))
  try {
    await target.write(new Blob([encodeWav(whole)], { type: 'audio/wav' }))
    setStatus(tr`已輸出 ${target.name}`)
  } catch (e) {
    fail(tr`輸出 WAV`, e)
  }
}

/* editing */

const selected = () => get().project.notes.filter((n) => get().selection.has(n.id))
const has = () => get().selection.size > 0

export const remove = (mode: 'close' | 'rest') => {
  commitNotes(deleteNotes(get().project.notes, get().selection, mode))
  select([])
}
export const copy = () => {
  if (has()) set({ clipboard: selected() })
}
export const cut = () => {
  if (!has()) return
  copy()
  remove('close')
}
export function paste() {
  const { project, selection, clipboard } = get()
  if (!clipboard.length) return
  const list = cloneNotes(clipboard)
  const i = project.notes.findIndex((n) => selection.has(n.id))
  commitNotes(insertAt(project.notes, i < 0 ? project.notes.length : i, list))
  select(list.map((n) => n.id))
}
function removeRests() {
  const { project } = get()
  const notes = dropRests(project.notes, targets())
  const count = project.notes.length - notes.length
  if (count) commitNotes(notes)
  select([])
  setStatus(tr`已刪除 ${count} 個休止符`)
}

async function editLabel() {
  const [n] = selected()
  if (!n) return
  const v = await askText(tr`標籤`, tr`文字`, n.label)
  if (v === undefined) return
  editNotes(new Set([n.id]), ({ label: _, ...m }) => (v.trim() ? { ...m, label: v.trim() } : m))
}

export const selectAll = () => select(get().project.notes.map((n) => n.id))

export function transpose(d: number) {
  editNotes(get().selection, (n) => ({ ...n, tone: Math.max(24, Math.min(107, n.tone + d)) }))
}

export function step(d: number, extend = false) {
  const { project, selection } = get()
  const idx = project.notes.flatMap((n, i) => (selection.has(n.id) ? [i] : []))
  let i = idx.length ? (d > 0 ? idx.at(-1)! : idx[0]) + d : 0
  while (project.notes[i] && isRest(project.notes[i])) i += d
  const n = project.notes[i]
  if (!n) return
  select(extend ? [...selection, n.id] : [n.id])
  reveal(n.id)
}

export const reveal = (id: number, edit = false) => window.dispatchEvent(new CustomEvent('roll:reveal', { detail: { id, edit } }))

/** Puts the lyrics on existing notes, from the first selected one on. */
export function fillLyrics(text: string) {
  const { project, selection } = get()
  const words = splitLyrics(text)
  const first = project.notes.findIndex((n) => selection.has(n.id))
  if (first < 0 || !words.length) return void msgBox(words.length ? tr`請先選取要填歌詞的第一個音符。` : tr`請先在歌詞欄輸入文字。`)
  const ids = project.notes.slice(first).filter((n) => !isRest(n)).slice(0, words.length).map((n) => n.id)
  editNotes(new Set(ids), (n) => ({ ...n, lyric: words[ids.indexOf(n.id)] }))
  select(ids)
}

/** New notes go before the selection, or at the end. */
export function insertLyrics(text: string) {
  const { project, selection, view } = get()
  const words = splitLyrics(text)
  if (!words.length) words.push(options().lyric)
  const i = project.notes.findIndex((n) => selection.has(n.id))
  const at = i < 0 ? project.notes.length : i
  const tone = (project.notes[i] ?? project.notes.findLast((n) => !isRest(n)))?.tone ?? 60
  const list = words.map((lyric) => withDefaults({ id: newId(), length: view.insertLength, lyric, tone }, defaults()))
  commitNotes(insertAt(project.notes, at, list))
  select(list.map((n) => n.id))
  reveal(list[0].id)
}

export function applyCrossfade(mode: 'p2p3' | 'p1p4') {
  const { project, bank, selection } = get()
  if (!bank) return void needBank()
  const { phones } = layout(project.notes, project.tempo, bank)
  const ids = has() ? selection : new Set(project.notes.map((n) => n.id))
  editNotes(ids, (n, i) => {
    const envelope = crossfade(phones, i, mode)
    return envelope ? { ...n, envelope } : n
  })
  setStatus(tr`已套用 ${mode === 'p2p3' ? 'P2P3' : 'P1P4'} 交叉淡化`)
}

export function applyFit() {
  const { project, bank } = get()
  if (!bank) return void needBank()
  const { phones } = layout(project.notes, project.tempo, bank)
  editNotes(targets(), (n, i) => acceptFit(n, phones[i]))
  setStatus(tr`已把自動調整的先行發聲與重疊寫進音符`)
}

/** A new STP moves the note on its pitch curve and so its phase a little; a few rounds settle it. */
const OPT_ROUNDS = 3

export async function applyOptimized() {
  const { project, bank } = get()
  const ids = targets()
  const idx = project.notes.flatMap((n, i) => (ids.has(n.id) ? [i] : []))
  if (!idx.length) return
  const [from, to] = [Math.max(0, idx[0] - 1), idx.at(-1)! + 1]
  stopPlay()
  if (!(await render(from, to)) || !bank) return
  let notes = project.notes
  const changed = new Set<number>()
  for (let round = 0; round < OPT_ROUNDS; round++) {
    const parts = await renderParts({ ...project, notes }, bank, from, to, { signal: new AbortController().signal })
    const stp = alignPhases(parts, (n) => ids.has(n.id))
    if (!stp.size) break
    stp.forEach((_, id) => changed.add(id))
    notes = notes.map((n) => (stp.has(n.id) ? { ...n, stp: stp.get(n.id) } : n))
  }
  if (get().project !== project) return
  if (changed.size) commitNotes(notes)
  setStatus(changed.size ? tr`已對齊 ${changed.size} 個音符的相位（寫進 STP）` : tr`沒有需要對齊的地方，或已經最佳化`)
}

export function renderPitch() {
  const { project, bank } = get()
  commitNotes(bakeMode2(project, bank, targets()))
  setStatus(tr`已把 Mode2 音高寫成 Mode1 曲線（關掉 Mode2 就會使用）`)
}

export const resetEnvelope = () => {
  if (!has()) return void msgBox(tr`請先選取音符。`)
  const { envelope } = defaults()
  editNotes(get().selection, ({ envelope: _, ...n }) => (envelope && !isRest(n) ? { ...n, envelope } : n))
}

export const toggleMode2 = () => {
  const { project } = get()
  commit({ ...project, mode2: !project.mode2 })
}

export function resetParams() {
  editNotes(get().selection, ({ id, length, lyric, tone, tempo, label }) => {
    const n: Note = { id, length, lyric, tone }
    if (tempo) n.tempo = tempo
    if (label) n.label = label
    return withDefaults(n, defaults())
  })
}

const targets = () => (has() ? get().selection : new Set(get().project.notes.map((n) => n.id)))
const mapLyrics = (fn: (s: string) => string) => editNotes(targets(), (n) => (isRest(n) ? n : { ...n, lyric: fn(n.lyric) }))

function convertVcv() {
  const { project, bank } = get()
  if (!bank) return void needBank()
  const ids = targets()
  const next = toVcv(project.notes.map((n) => n.lyric), (l) => isRest({ lyric: l }), (alias, i) => !!bank.find(alias, project.notes[i].tone))
  const count = project.notes.filter((n, i) => ids.has(n.id) && next[i] !== n.lyric).length
  if (!count) return void msgBox(tr`沒有歌詞可以轉換。這個音源可能是單獨音（CV），沒有「a か」這類連續音別名。`, { title: tr`連續音轉換` })
  editNotes(ids, (n, i) => ({ ...n, lyric: next[i] }))
  setStatus(tr`已轉換 ${count} 個歌詞`)
}

function addVibrato() {
  const { project } = get()
  const tl = timeline(project.notes, project.tempo)
  const ids = targets()
  editNotes(ids, (n, i) => (isRest(n) || n.vibrato || tl[i].dur < 400 ? n : { ...n, vibrato: defaults().vibrato }))
}

const addPortamento = () => editNotes(targets(), (n) => (isRest(n) || n.pitch ? n : { ...n, pitch: defaults().pitch }))

async function runQuantize() {
  commitNotes(quantize(get().project.notes, targets(), get().view.snap))
}

async function runTranspose() {
  const v = await askNumber(tr`移調`, tr`半音數`, 0)
  if (v) editNotes(targets(), (n) => ({ ...n, tone: Math.max(24, Math.min(107, n.tone + Math.round(v))) }))
}

/* MIDI */

/** Step input: every key goes in after the selection and becomes the new selection. */
function midiNote(tone: number) {
  const { midiRec, view, project, selection } = get()
  if (view.keySound) beep(tone)
  if (!midiRec) return
  const n = withDefaults({ id: newId(), length: view.insertLength, lyric: options().lyric, tone: Math.max(24, Math.min(107, tone)) }, defaults())
  const last = project.notes.findLastIndex((x) => selection.has(x.id))
  commitNotes(insertAt(project.notes, last < 0 ? project.notes.length : last + 1, [n]))
  select([n.id])
  reveal(n.id)
}

async function openMidi() {
  if (get().midi) return true
  try {
    const names = await connectMidi(midiNote)
    set({ midi: true })
    setStatus(names.length ? `MIDI IN: ${names.join(tr`、`)}` : tr`已連接 MIDI，但還沒有找到裝置。插上後會自動使用。`)
    return true
  } catch (e) {
    const missing = e instanceof DOMException && e.name === 'NotSupportedError'
    void msgBox(missing ? tr`這個瀏覽器不支援 Web MIDI。請改用 Chrome、Edge 或 Firefox。` : tr`瀏覽器沒有允許使用 MIDI。請在網站權限裡開啟後再試一次。`, { title: 'MIDI', icon: 'warn' })
    return false
  }
}

export async function toggleMidi() {
  if (!get().midi) return void openMidi()
  disconnectMidi()
  set({ midi: false, midiRec: false, mtc: false })
  setStatus(tr`已中斷 MIDI`)
}
export async function toggleMidiRec() {
  if (get().midiRec) return set({ midiRec: false })
  // Audio may only start inside a click, not on a MIDI message.
  audio()
  if (await openMidi()) set({ midiRec: true })
}
export async function toggleMtc() {
  if (get().mtc) return set({ mtc: false })
  if (await openMidi()) set({ mtc: true })
}

const LANGS: [Lang, string][] = [['zh', '中文'], ['ja', '日本語'], ['en', 'English']]

async function changeLang(l: Lang) {
  if (l === lang) return
  if (get().past.length && (await msgBox(tr`換語言需要重新載入頁面。專案會自動保留，但復原紀錄會清除。`, { title: 'Language', icon: 'question', buttons: [tr`重新載入`, tr`取消`] })) !== 0) return
  // The project is saved on the way out; the browser need not ask again.
  set({ dirty: false })
  switchLang(l)
}

/* plugins */

export async function installPlugin(f: Blob, name: string) {
  try {
    const source = await f.text()
    if (!/\bmain\b/.test(source)) throw new Error(tr`這個檔案裡沒有 function main()，不是外掛。`)
    const p = savePlugin(source, name.replace(/\.js$/i, ''))
    setStatus(tr`已加入外掛「${p.name}」`)
  } catch (e) {
    fail(tr`加入外掛`, e)
  }
}

export async function addPluginFile() {
  const [f] = await pickFiles('.js')
  if (f) await installPlugin(f, f.name)
}

const showPlugins = () => openWin({ title: tr`外掛管理`, icon: 'props', single: 'plugins', width: 460, body: <PluginManager /> })

export function startPlugin(p: Plugin) {
  if (!parsePlugin(p.source).options.length) return void execPlugin(p, {})
  openWin({ title: p.name, icon: 'props', width: 320, body: <PluginOptions plugin={p} run={(o) => void execPlugin(p, o)} /> })
}

async function execPlugin(p: Plugin, options: PluginInput['options']) {
  const { project, selection, bank } = get()
  const range = pluginRange(project.notes, selection)
  setStatus(tr`正在執行「${p.name}」…`)
  try {
    const out = await runPlugin(p.source, pluginInput(project, range, bank?.info.name ?? '', options))
    if (get().project !== project) throw new Error(tr`執行途中專案被改過，所以沒有套用結果。請再執行一次。`)
    const { notes, changed } = pluginResult(project, range, out)
    commitNotes(notes)
    select(changed.map((n) => n.id))
    setStatus(tr`「${p.name}」完成（${changed.length} 個音符）`)
  } catch (e) {
    setStatus(tr`就緒`)
    fail(p.name, e instanceof DOMException && e.name === 'TimeoutError' ? new Error(tr`外掛超過 10 秒沒有回應，已經停止。`) : e)
  }
}

/* search */

let lastFind = ''

export function findNext(back = false) {
  if (!lastFind) return findLyric()
  const { notes } = get().project
  const chosen = (n: Note) => get().selection.has(n.id)
  const from = back ? Math.max(0, notes.findIndex(chosen)) : notes.findLastIndex(chosen) + 1
  const ring = [...notes.slice(from), ...notes.slice(0, from)]
  const hit = (back ? ring.reverse() : ring).find((n) => n.lyric.includes(lastFind))
  if (!hit) return void msgBox(tr`找不到「${lastFind}」。`)
  select([hit.id])
  reveal(hit.id)
}

export async function findLyric() {
  const v = await askText(tr`尋找歌詞`, tr`歌詞`, lastFind)
  if (!v) return
  lastFind = v
  findNext()
}

function findMissing() {
  const { project, bank } = get()
  if (!bank) return void needBank()
  const list = project.notes.filter((n) => !isRest(n) && !bank.find(n.lyric, n.tone))
  if (!list.length) return void msgBox(tr`所有歌詞在音源裡都找得到。`)
  select(list.map((n) => n.id))
  reveal(list[0].id)
  setStatus(tr`音源沒有 ${list.length} 個音符的歌詞`)
}

async function goToBar() {
  const v = await askNumber(tr`跳到小節`, tr`小節（從 0 開始）`, 0)
  if (v !== undefined) scrollToTick(Math.max(0, Math.floor(v)) * get().view.beats * 480)
}

const scrollToTick = (tick: number) => window.dispatchEvent(new CustomEvent('roll:goto', { detail: tick }))
const goTo = (n: Note | undefined) => {
  if (!n) return
  select([n.id])
  reveal(n.id)
}
export const goFirst = () => goTo(get().project.notes.find((n) => !isRest(n)))
export const goLast = () => goTo(get().project.notes.findLast((n) => !isRest(n)))
const labelled = () => get().project.notes.filter((n) => n.label)
function nextLabel() {
  const { project, selection } = get()
  const from = project.notes.findLastIndex((n) => selection.has(n.id)) + 1
  goTo(project.notes.slice(from).find((n) => n.label) ?? labelled()[0])
}
const goEnd = () => scrollToTick(totalTicks(get().project.notes))

/* dialogs */

const withNote = (open: (ids: number[]) => void) => {
  const ids = selected().map((n) => n.id)
  if (ids.length) open(ids)
  else void msgBox(tr`請先選取音符。`)
}

export const showOptions = () => openWin({ title: tr`選項`, icon: 'props', single: 'options', width: 400, body: <OptionsDialog /> })
export const showProject = () => openWin({ title: tr`專案屬性`, icon: 'props', single: 'project', width: 400, body: <ProjectDialog /> })
export const showNote = () => withNote((ids) => openWin({ title: ids.length > 1 ? tr`音符屬性（${ids.length} 個音符）` : tr`音符屬性`, icon: 'props', width: 380, body: <NoteDialog ids={ids} /> }))
export const showEnvelope = () => withNote((ids) => openWin({ title: tr`包絡線`, width: 460, body: <EnvelopeDialog ids={ids} /> }))
export const showPitch = () => withNote((ids) => openWin({ title: tr`音高與顫音`, icon: 'pitch', width: 460, body: <PitchDialog ids={ids} /> }))
export const showLyrics = () => withNote((ids) => openWin({ title: tr`批次填入歌詞`, width: 380, body: <LyricsDialog ids={ids} /> }))
export const showAbout = () => openWin({ title: tr`關於 Retro UTAU`, single: 'about', width: 380, body: <AboutBody /> })
export const showHelp = () => openWin({ title: tr`操作說明`, icon: 'help', single: 'help', resizable: { w: 480, h: 420 }, body: <HelpBody /> })

/* menus */

export const BEATS = [2, 3, 4, 5]

export const LENGTHS: [string, number][] = [
  [tr`L1 全音符`, 1920], [tr`L2. 附點二分`, 1440], [tr`L2 二分音符`, 960], [tr`L4. 附點四分`, 720], [tr`L4 四分音符`, 480], [tr`L8. 附點八分`, 360], [tr`L8 八分音符`, 240],
  [tr`L12 三連八分`, 160], [tr`L16 十六分音符`, 120], [tr`L24 三連十六分`, 80], [tr`L32 三十二分音符`, 60],
]

const editItems = (): MenuItem[] => [
  { label: tr`剪下(T)`, key: key('X'), disabled: !has(), run: cut },
  { label: tr`複製(C)`, key: key('C'), disabled: !has(), run: copy },
  { label: tr`貼上(P)`, key: key('V'), disabled: !get().clipboard.length, run: paste },
  { label: tr`刪除(D)`, key: 'Del', disabled: !has(), run: () => remove('close') },
  { label: tr`改成休止符`, key: 'Shift+Del', disabled: !has(), run: () => remove('rest') },
]

const merge = () => commitNotes(joinNotes(get().project.notes, get().selection))

export function noteMenu(split?: () => void): MenuItem[] {
  const none = !has()
  return [
    { label: tr`播放`, icon: 'play', disabled: none, run: () => void playNotes() },
    { label: tr`清除快取`, run: clearCache },
    '-',
    ...editItems(),
    '-',
    { label: tr`在這裡分割`, disabled: !split, run: split },
    { label: tr`合併音符`, disabled: get().selection.size < 2, run: merge },
    { label: tr`重設參數`, disabled: none, run: resetParams },
    { label: tr`標籤…`, disabled: none, run: () => void editLabel() },
    '-',
    { label: tr`包絡線…`, disabled: none, run: showEnvelope },
    { label: tr`音高與顫音…`, icon: 'pitch', disabled: none, run: showPitch },
    { label: tr`原音設定…`, icon: 'wav', disabled: none, run: () => void showOto(selected()[0]?.lyric) },
    '-',
    { label: tr`音符屬性…`, key: key('E'), icon: 'props', disabled: none, run: showNote },
  ]
}

const clearCache = () => {
  clearRenderCache()
  setStatus(tr`已清除算繪快取`)
}

export const MENUS: { label: string; items: () => MenuItem[] }[] = [
  {
    label: tr`檔案(F)`,
    items: () => [
      { label: tr`新增(N)`, icon: 'new', run: () => void fileNew() },
      { label: tr`開啟舊檔(O)…`, key: key('O'), icon: 'open', run: () => void fileOpen() },
      {
        label: tr`最近的檔案`, disabled: !useRecent.getState().list.length,
        items: [...useRecent.getState().list.map((r): MenuItem => ({ label: r.name, run: () => void openRecent(r) })), '-', { label: tr`清除清單`, run: forgetRecent }],
      },
      { label: tr`儲存檔案(S)`, key: key('S'), icon: 'save', run: () => void save() },
      { label: tr`另存新檔(A)…`, key: isMac ? '⇧⌘S' : 'Ctrl+Shift+S', run: () => void saveAs() },
      { label: tr`把選取範圍存成 UST…`, disabled: !has(), run: () => void saveSelection() },
      '-',
      { label: tr`附加另一個 UST…`, run: () => void appendUst() },
      { label: tr`匯入 MIDI(I)…`, run: () => void importMidi() },
      '-',
      { label: tr`開啟範例「さくらさくら」`, run: () => void fileDemo() },
    ],
  },
  {
    label: tr`編輯(E)`,
    items: () => [
      { label: tr`復原(U)`, key: key('Z'), icon: 'undo', disabled: !get().past.length, run: undo },
      { label: tr`重做(Y)`, key: isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z', icon: 'redo', disabled: !get().future.length, run: redo },
      '-',
      ...editItems(),
      '-',
      { label: tr`全選(A)`, key: key('A'), run: selectAll },
      '-',
      { label: tr`插入休止符(I)`, run: () => insertLyrics('R') },
      { label: has() ? tr`刪除選取範圍的休止符` : tr`刪除所有休止符`, run: removeRests },
      { label: tr`標籤…`, disabled: !has(), run: () => void editLabel() },
      '-',
      { label: tr`選取範圍上移(U)`, key: '↑', disabled: !has(), run: () => transpose(1) },
      { label: tr`選取範圍下移(D)`, key: '↓', disabled: !has(), run: () => transpose(-1) },
      { label: tr`移調(N)…`, run: () => void runTranspose() },
      '-',
      { label: tr`合併音符(M)`, key: key('U'), disabled: get().selection.size < 2, run: merge },
      { label: tr`量化到格線(Q)`, run: () => void runQuantize() },
      { label: tr`批次填入歌詞(L)…`, key: key('L'), disabled: !has(), run: showLyrics },
      '-',
      {
        label: tr`選取範圍(O)`,
        items: [
          { label: tr`自動轉成連續音歌詞(V)`, run: convertVcv },
          { label: tr`套用自動調整(A)`, run: applyFit },
          { label: tr`交叉淡化包絡線 p2p3(N)`, run: () => applyCrossfade('p2p3') },
          { label: tr`交叉淡化包絡線 p1p4(M)`, run: () => applyCrossfade('p1p4') },
          { label: tr`交叉淡化最佳化(C)`, run: () => void applyOptimized() },
          { label: tr`重設包絡線(R)`, disabled: !has(), run: resetEnvelope },
          { label: tr`重設所有參數`, disabled: !has(), run: resetParams },
          '-',
          { label: tr`音高與顫音(P)…`, icon: 'pitch', disabled: !has(), run: showPitch },
          { label: tr`包絡線(E)…`, disabled: !has(), run: showEnvelope },
        ],
      },
      '-',
      { label: tr`改變長度時推移後面的音符`, checked: get().view.ripple, run: () => setView({ ripple: !get().view.ripple }) },
      { label: tr`音符屬性(R)…`, key: key('E'), icon: 'props', disabled: !has(), run: showNote },
    ],
  },
  {
    label: tr`檢視(V)`,
    items: () => {
      const v = get().view
      const flag = (label: string, k: 'showPitch' | 'showEnvelope' | 'showRests' | 'showParams' | 'followPlayback', hint?: string): MenuItem => ({ label, key: hint, checked: v[k], run: () => setView({ [k]: !v[k] }) })
      return [
        { label: tr`放大(I)`, icon: 'zoomIn', key: isMac ? tr`⌘ + 滾輪` : tr`Ctrl + 滾輪`, run: () => setView({ zoom: Math.min(480, v.zoom * 1.5) }) },
        { label: tr`縮小(O)`, icon: 'zoomOut', run: () => setView({ zoom: Math.max(16, v.zoom / 1.5) }) },
        { label: tr`列高`, items: [14, 18, 24, 32].map((h) => ({ label: `${h} px`, radio: true, checked: v.rowH === h, run: () => setView({ rowH: h }) })) },
        { label: tr`拍號`, items: BEATS.map((b) => ({ label: `${b}/4`, radio: true, checked: v.beats === b, run: () => setView({ beats: b }) })) },
        '-',
        flag(tr`音高線(H)`, 'showPitch', 'F4'), flag(tr`包絡線`, 'showEnvelope'), flag(tr`休止符`, 'showRests'), flag(tr`音符參數`, 'showParams'), flag(tr`播放時自動捲動`, 'followPlayback'),
        '-',
        {
          label: '語言 / Language',
          items: LANGS.map(([l, label]): MenuItem => ({ label, radio: true, checked: l === lang, run: () => void changeLang(l) })),
        },
      ]
    },
  },
  {
    label: tr`搜尋(S)`,
    items: () => [
      { label: tr`尋找歌詞…`, key: key('F'), run: () => void findLyric() },
      { label: tr`往後找(F)`, key: 'F3', run: () => void findNext() },
      { label: tr`往前找(B)`, key: 'Shift+F3', run: () => void findNext(true) },
      { label: tr`選取音源沒有的歌詞`, run: findMissing },
      '-',
      { label: tr`下一個音符(N)`, key: '→', run: () => step(1) },
      { label: tr`上一個音符(B)`, key: '←', run: () => step(-1) },
      '-',
      { label: tr`跳到標籤`, disabled: !labelled().length, items: labelled().map((n) => ({ label: n.label!, run: () => goTo(n) })) },
      { label: tr`下一個標籤`, disabled: !labelled().length, run: nextLabel },
      { label: tr`跳到小節…`, run: () => void goToBar() },
      { label: tr`跳到第一個音符(F)`, run: goFirst },
      { label: tr`跳到最後一個音符(L)`, run: goLast },
      { label: tr`跳到開頭(T)`, run: () => scrollToTick(0) },
      { label: tr`跳到結尾(E)`, run: goEnd },
    ],
  },
  {
    label: tr`專案(P)`,
    items: () => [
      { label: tr`算繪成 WAV 檔(R)…`, icon: 'wav', run: () => void exportWav() },
      '-',
      { label: tr`伴奏音軌…`, icon: 'speaker', run: showTrack },
      '-',
      { label: tr`專案屬性(R)…`, icon: 'props', run: showProject },
    ],
  },
  {
    label: tr`播放(L)`,
    items: () => [
      { label: tr`播放選取範圍／全曲(O)`, key: 'F5', icon: 'play', run: () => void playNotes() },
      { label: tr`從選取處播到最後`, key: tr`Shift+空白鍵`, run: () => void playNotes('from') },
      { label: tr`從頭播放全曲`, run: () => void playNotes('all') },
      { label: tr`暫停／繼續(P)`, key: 'F6', icon: 'pause', disabled: !get().playing, run: togglePause },
      { label: tr`停止(T)`, key: 'F7', icon: 'stop', run: stopPlay },
      '-',
      { label: tr`重播上次的聲音`, key: 'F8', disabled: !last, run: replay },
      { label: tr`儲存上次的聲音…`, icon: 'wav', disabled: !last, run: () => void saveLast() },
    ],
  },
  {
    label: tr`工具(T)`,
    items: () => [
      { label: tr`音源管理(M)…`, icon: 'voice', run: showBanks },
      { label: tr`原音設定(G)…`, key: key('G'), icon: 'wav', run: () => void showOto(selected()[0]?.lyric) },
      { label: tr`編輯 prefix.map(P)…`, disabled: !get().bank, run: showPrefixMap },
      { label: tr`產生頻率表(F)…`, disabled: !get().bank, run: showTables },
      { label: tr`音源資訊(I)…`, disabled: !get().bank, run: showReadme },
      '-',
      { label: tr`音符預設值(D)…`, icon: 'props', run: showDefaults },
      '-',
      { label: tr`清除算繪快取`, run: clearCache },
      '-',
      {
        label: tr`外掛(N)`,
        items: [
          { label: tr`轉成連續音（か → a か）`, run: convertVcv },
          { label: tr`轉回單獨音（a か → か）`, run: () => mapLyrics(bareLyric) },
          { label: tr`羅馬字 → 平假名`, run: () => mapLyrics(romajiToHira) },
          { label: tr`片假名 → 平假名`, run: () => mapLyrics(kataToHira) },
          '-',
          { label: tr`補上滑音`, run: addPortamento },
          { label: tr`長音加上顫音`, run: addVibrato },
          '-',
          ...usePlugins.getState().list.map((p): MenuItem => ({ label: p.name, run: () => startPlugin(p) })),
          { label: tr`外掛管理(M)…`, run: showPlugins },
        ],
      },
      '-',
      { label: tr`選項(O)…`, icon: 'props', run: showOptions },
    ],
  },
  {
    label: tr`說明(H)`,
    items: () => [
      { label: tr`操作說明(H)`, key: 'F1', icon: 'help', run: showHelp },
      { label: tr`關於 Retro UTAU(A)`, run: showAbout },
    ],
  },
]

export function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement
  if (t.closest('input[type=text], textarea, select, [role=dialog]')) return
  const mod = isMac ? e.metaKey : e.ctrlKey
  const k = e.key.toLowerCase()
  const run = (fn: () => unknown) => {
    e.preventDefault()
    fn()
  }
  if (mod) {
    if (k === 'z') return run(e.shiftKey ? redo : undo)
    if (k === 'y') return run(redo)
    if (k === 's') return run(e.shiftKey ? saveAs : save)
    if (k === 'o') return run(fileOpen)
    if (k === 'a') return run(selectAll)
    if (k === 'x') return run(cut)
    if (k === 'c') return run(copy)
    if (k === 'v') return run(paste)
    if (k === 'e' && has()) return run(showNote)
    if (k === 'l' && has()) return run(showLyrics)
    if (k === 'f') return run(findLyric)
    if (k === 'u') return run(merge)
    if (k === 'g') return run(() => showOto(selected()[0]?.lyric))
    return
  }
  if (e.key === ' ') return run(() => (e.shiftKey ? playNotes('from') : togglePlay()))
  if (e.key === 'F1') return run(showHelp)
  if (e.key === 'F3') return run(() => findNext(e.shiftKey))
  if (e.key === 'F4') return run(() => setView({ showPitch: !get().view.showPitch }))
  if (e.key === 'F5') return run(pressPlay)
  if (e.key === 'F6') return run(togglePause)
  if (e.key === 'F7') return run(stopPlay)
  if (e.key === 'F8') return run(replay)
  if (e.key === 'Delete' || e.key === 'Backspace') return run(() => remove(e.shiftKey ? 'rest' : 'close'))
  if (e.key === 'ArrowUp') return run(() => transpose(e.shiftKey ? 12 : 1))
  if (e.key === 'ArrowDown') return run(() => transpose(e.shiftKey ? -12 : -1))
  if (e.key === 'ArrowLeft') return run(() => step(-1, e.shiftKey))
  if (e.key === 'ArrowRight') return run(() => step(1, e.shiftKey))
  if (e.key === 'Escape') return run(() => select([]))
  if (e.key === 'Enter' && get().selection.size) return run(() => reveal([...get().selection][0], true))
  if (k === '1') return run(() => set({ tool: 'select' }))
  if (k === '2') return run(() => set({ tool: 'pencil' }))
  if (k === '3') return run(() => set({ tool: 'pitch' }))
}

