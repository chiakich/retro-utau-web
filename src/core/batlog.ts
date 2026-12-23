import type { ResampleJob } from './render'
import { velocityRatio } from './timing'

/** Text that UTAU 0.4.19's temp.bat, resampler.exe and wavtool.exe leave on the console. */

const CWD = 'C:\\Users\\test\\AppData\\Local\\Temp\\utau1'
const CACHE = `${CWD}\\temp.cache`

export function progressLine(at: number, total: number) {
  const n = Math.round((at / total) * 40)
  return `${'#'.repeat(n)}${'-'.repeat(40 - n)}(${at}/${total})`
}

/** wavtool prints the size of its input without the 8-byte RIFF header; a missing file counts as empty. */
export const wavtoolLines = (samples = 0) => ['samples/sec:44100', `infile_size:${36 + samples * 2}`]

const CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** index_lyric_tone_code.wav, where the code changes with the parameters. */
export function cacheName(job: ResampleJob, index: number) {
  let h = 2166136261
  for (const c of job.args.join(' ')) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  let code = ''
  for (let i = 0; i < 6; i++, h = Math.imul(h, 1664525) + 1013904223 >>> 0) code += CODE[(h >>> 16) % CODE.length]
  return `${index}_${job.phone.note.lyric.replace(/[\\/:*?"<>|]/g, '_')}_${job.args[0]}_${code}.wav`
}

export interface ResamplerLog {
  head: string[]
  /** The "source -> output" frame counter, which overwrites itself between head and tail. */
  counter: (frame: number) => string
  frames: number
  tail: string[]
}

/** `over`: ended by \r, so the next line takes its place. `ms`: how long it stays before the next one. */
export interface ConsoleLine { text: string; over?: boolean; ms: number }

// The original prints its parameters at once and then spends its time in the counters.
const PRINT_MS = 4
const COUNT_MS = 1
const FILTER_MS = 4
const WAVTOOL_MS = 30

export const plain = (lines: string[]): ConsoleLine[] => lines.map((text) => ({ text, ms: PRINT_MS }))

export const wavtoolOutput = (samples = 0): ConsoleLine[] => {
  const [rate, size] = wavtoolLines(samples)
  return [{ text: rate, ms: PRINT_MS }, { text: size, ms: WAVTOOL_MS }]
}

export function resamplerOutput({ head, counter, frames, tail }: ResamplerLog): ConsoleLine[] {
  const over = (text: string, ms: number): ConsoleLine => ({ text, over: true, ms })
  const count = (n: number) => Array.from({ length: n + 1 }, (_, i) => i)
  return [
    ...plain(head),
    // Frame 0 is announced twice, first with the source frame before it.
    over(counter(0).replace(/^-?\d+/, (n) => String(Number(n) - 1)), COUNT_MS),
    ...count(frames).map((n) => over(counter(n), COUNT_MS)),
    ...plain(tail.slice(0, 2)),
    ...count(Math.floor(frames / 10)).map((n) => over(`${n * 5 + 16}->${n * 5} `, FILTER_MS)),
    ...plain(tail.slice(2)),
  ]
}

export function resamplerLog(job: ResampleJob, index: number, source: { hz: number; samples: number }): ResamplerLog {
  const [, velocity, flags, offset, length, consonant, cutoff, intensity, modulation] = job.args
  const flag = (name: string) => {
    const m = new RegExp(`${name}([-+]?\\d+(?:\\.\\d+)?)`).exec(flags)
    return m ? Number(m[1]) : undefined
  }
  const hz = 440 * 2 ** ((job.phone.note.tone - 69) / 12) * 2 ** ((flag('t') ?? 0) / 1200)
  const l = flag('L')
  const factor = Math.min(35, Math.max(0, l === undefined ? Math.round(Math.round(hz / 43) * (flag('F') ?? 1)) : Math.round(4 * l)))
  const fixed = (Number(consonant) * 44100) / 1000
  const ratio = velocityRatio(flag('a') ?? Number(velocity))
  const start = Math.trunc((Number(offset) * 44100) / 1000)
  const cut = (Number(cutoff) * 44100) / 1000
  const usable = cut < 0 ? Math.floor(-cut) : Math.floor(source.samples - start - cut) - 1
  const exact = ((Number(length) + 1) * 44100) / 1000
  const out = outputSamples(Number(length))
  // A vowel is stretched when too short, never compressed: the surplus is dropped.
  const from = Math.max(fixed + 1, Math.min(usable, exact - fixed * ratio + fixed))
  const tempo = Math.max(1, (exact - fixed * ratio) / (from - fixed))
  return {
    head: [
      ':1.0000',
      `終りのブランク ${Math.max(0, Number(cutoff)).toFixed(3)}`,
      `ボリューム ${(Number(intensity) / 100).toFixed(3)}%`,
      `モジュレーション ${(Number(modulation) / 100).toFixed(3)}%`,
      `${source.hz.toFixed(3)}Hz→${hz.toFixed(3)}Hz`,
      `長さ ${Math.floor(from)} → ${out}`,
      `tempo ${tempo.toFixed(6)} `,
      ` fixed_len ${fixed.toFixed(6)} `,
      ` fixed_len2 ${(fixed * ratio).toFixed(6)} `,
      ` velocity ${ratio.toFixed(6)}`,
      '処理開始',
    ],
    counter: (frame) => {
      const at = frame * 256
      const src = at < fixed * ratio ? at / ratio : fixed + (at - fixed * ratio) / tempo
      return `${Math.ceil((start + src) / 256)} -> ${frame}  `
    },
    frames: Math.max(0, Math.floor(out / 256) - 1),
    tail: [
      `filter low=${(factor * 43).toFixed(3)}Hz factor=${factor} gen=${(2 ** ((flag('g') ?? 0) / 60)).toFixed(2)} fce=1.00 `,
      'フィルタ中',
      '完了しました。',
      `生成ファイル：${CACHE}\\${cacheName(job, index)}`,
    ],
  }
}

export const outputSamples = (ms: number) => Math.floor(((ms + 1) * 44100) / 1000 + 0.5)

/** The copy and del lines have no `@` in temp.bat, so cmd echoes them. */
export const closingLines = (output: string) => [
  '',
  `${CWD}>copy /Y "${output}.whd" /B + "${output}.dat" /B "${output}" `,
  `${output}.whd`,
  `${output}.dat`,
  '        1 file(s) copied.',
  '',
  `${CWD}>del "${output}.whd" `,
  '',
  `${CWD}>del "${output}.dat" `,
]
