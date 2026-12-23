const ROWS: [string, string][] = [
  ['', 'あいうえお'], ['k', 'かきくけこ'], ['g', 'がぎぐげご'], ['s', 'さすぃすせそ'], ['z', 'ざずぃずぜぞ'],
  ['t', 'たてぃとぅてと'], ['d', 'だでぃどぅでど'], ['n', 'なにぬねの'], ['h', 'はひふへほ'], ['b', 'ばびぶべぼ'],
  ['p', 'ぱぴぷぺぽ'], ['m', 'まみむめも'], ['r', 'らりるれろ'], ['f', 'ふぁふぃふふぇふぉ'], ['v', 'ゔぁゔぃゔゔぇゔぉ'],
  ['w', 'わうぃううぇを'],
]
const SMALL = 'ぁぃぅぇぉゃゅょゎ'
const V = 'aiueo'

const ROMAJI = new Map<string, string>([
  ['shi', 'し'], ['si', 'し'], ['ji', 'じ'], ['zi', 'じ'], ['chi', 'ち'], ['ti', 'ち'], ['tsu', 'つ'], ['tu', 'つ'], ['n', 'ん'], ['nn', 'ん'],
  ['ya', 'や'], ['yu', 'ゆ'], ['yo', 'よ'], ['ye', 'いぇ'], ['tha', 'てゃ'], ['thi', 'てぃ'], ['di', 'でぃ'], ['du', 'どぅ'],
  ['tsa', 'つぁ'], ['tsi', 'つぃ'], ['tse', 'つぇ'], ['tso', 'つぉ'],
])

const splitKana = (s: string) => {
  const out: string[] = []
  for (const c of s) SMALL.includes(c) && out.length ? (out[out.length - 1] += c) : out.push(c)
  return out
}

for (const [c, kana] of ROWS) splitKana(kana).forEach((k, i) => ROMAJI.has(c + V[i]) || ROMAJI.set(c + V[i], k))
const GLIDES: [string, string][] = [
  ['ky', 'き'], ['gy', 'ぎ'], ['sh', 'し'], ['sy', 'し'], ['j', 'じ'], ['jy', 'じ'], ['zy', 'じ'], ['ch', 'ち'], ['ty', 'ち'], ['cy', 'ち'],
  ['ny', 'に'], ['hy', 'ひ'], ['by', 'び'], ['py', 'ぴ'], ['my', 'み'], ['ry', 'り'], ['dy', 'で'],
]
for (const [c, k] of GLIDES) {
  for (const [v, s] of [['a', 'ゃ'], ['u', 'ゅ'], ['o', 'ょ'], ['e', 'ぇ']]) ROMAJI.has(c + v) || ROMAJI.set(c + v, k + s)
}

export const kataToHira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
export const romajiToHira = (s: string) => ROMAJI.get(s.trim().toLowerCase()) ?? s

const VOWELS: Record<string, string> = {
  a: 'あかがさざただなはばぱまやらわぁゃゎ', i: 'いきぎしじちぢにひびぴみりぃ', u: 'うくぐすずつづぬふぶぷむゆるゔぅゅ',
  e: 'えけげせぜてでねへべぺめれぇ', o: 'おこごそぞとどのほぼぽもよろをぉょ', n: 'んン',
}

export function vowelOf(lyric: string): string | undefined {
  const last = kataToHira(romajiToHira(bareLyric(lyric))).replace(/[^ぁ-ゖ]/g, '').at(-1)
  return last && Object.keys(VOWELS).find((v) => VOWELS[v].includes(last))
}

/** Drops a VCV prefix: "a か" -> "か". */
export const bareLyric = (s: string) => s.replace(/^\??(?:[aiueon\-*]) (?=\S)/i, '')

/** Splits typed text into notes: by spaces when there are any, else by kana or character. */
export function splitLyrics(text: string): string[] {
  const t = text.trim()
  if (!t) return []
  if (/\s/.test(t)) return t.split(/\s+/)
  if (/^[\x21-\x7e]+$/.test(t)) return [t]
  return splitKana(t)
}

/** Continuous-sound aliases; a lyric whose alias is not in the bank stays as it is. */
export function toVcv(lyrics: string[], rest: (s: string) => boolean, has: (alias: string, i: number) => boolean): string[] {
  let prev = '-'
  return lyrics.map((l, i) => {
    if (rest(l)) {
      prev = '-'
      return l
    }
    const bare = bareLyric(l)
    const alias = `${prev} ${bare}`
    prev = vowelOf(bare) ?? prev
    return has(alias, i) ? alias : l
  })
}
