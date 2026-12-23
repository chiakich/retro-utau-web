export type TextEncodingName = 'utf-8' | 'shift_jis' | 'gb18030'

export function decodeText(bytes: Uint8Array, hint?: TextEncodingName): string {
  const order: TextEncodingName[] = hint ? [hint, 'utf-8', 'shift_jis', 'gb18030'] : ['utf-8', 'shift_jis', 'gb18030']
  for (const enc of order) {
    try {
      return new TextDecoder(enc, { fatal: true }).decode(bytes)
    } catch {
      continue
    }
  }
  return new TextDecoder('shift_jis').decode(bytes)
}

let sjisTable: Map<string, number> | undefined

function getSjisTable() {
  if (sjisTable) return sjisTable
  const map = new Map<string, number>()
  const dec = new TextDecoder('shift_jis')
  const add = (code: number, bytes: number[]) => {
    const s = dec.decode(new Uint8Array(bytes))
    if (s.length === 1 && s !== '\ufffd' && !map.has(s)) map.set(s, code)
  }
  for (let b = 0; b < 0x80; b++) add(b, [b])
  for (let b = 0xa1; b <= 0xdf; b++) add(b, [b])
  for (let hi = 0x81; hi <= 0xfc; hi++) {
    // 0xED/0xEE duplicate the IBM extensions at 0xFA-0xFC, which Windows writes.
    if ((hi > 0x9f && hi < 0xe0) || hi === 0xed || hi === 0xee) continue
    for (let lo = 0x40; lo <= 0xfc; lo++) if (lo !== 0x7f) add((hi << 8) | lo, [hi, lo])
  }
  return (sjisTable = map)
}

/** Returns null when a character has no Shift_JIS code. */
export function encodeSjis(text: string): Uint8Array<ArrayBuffer> | null {
  const table = getSjisTable()
  const out: number[] = []
  for (const ch of text) {
    const code = table.get(ch)
    if (code === undefined) return null
    if (code > 0xff) out.push(code >> 8)
    out.push(code & 0xff)
  }
  return new Uint8Array(out)
}

/** Zip tools without the UTF-8 flag store raw local-codepage bytes, which fflate hands back as latin1. */
export function fixZipName(name: string): string {
  let high = false
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i)
    if (c > 0xff) return name
    if (c > 0x7f) high = true
  }
  return high ? decodeText(Uint8Array.from(name, (c) => c.charCodeAt(0))) : name
}
