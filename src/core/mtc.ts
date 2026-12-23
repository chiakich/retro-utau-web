const RATES = [24, 25, 30000 / 1001, 30]

/** Turns MIDI Time Code messages into a position in ms. */
export class MtcReader {
  private parts: number[] = []

  /** Quarter frames give a position once eight of them, 0 to 7, have arrived; a full frame gives it at once. */
  read(m: ArrayLike<number>): number | undefined {
    if (m[0] === 0xf0 && m[1] === 0x7f && m[3] === 1 && m[4] === 1 && m.length >= 10) {
      this.parts = []
      return time(m[5], m[6], m[7], m[8], 0)
    }
    if (m[0] !== 0xf1) return undefined
    const piece = m[1] >> 4
    if (piece !== this.parts.length) this.parts = []
    // A song that starts or runs backwards mid-cycle waits for the next piece 0.
    if (piece !== this.parts.length) return undefined
    this.parts.push(m[1] & 15)
    if (piece < 7) return undefined
    const [f0, f1, s0, s1, m0, m1, h0, h1] = this.parts
    this.parts = []
    // The time was that of piece 0; the other seven quarters of a frame have passed since.
    return time(h0 | (h1 << 4), m0 | (m1 << 4), s0 | (s1 << 4), f0 | (f1 << 4), 7 / 4)
  }
}

function time(hr: number, min: number, sec: number, frame: number, late: number): number {
  const type = (hr >> 5) & 3
  const rate = RATES[type]
  const minutes = (hr & 31) * 60 + min
  if (type !== 2) return (minutes * 60 + sec) * 1000 + ((frame + late) * 1000) / rate
  // Drop-frame skips two frame numbers a minute, except every tenth.
  const frames = (minutes * 60 + sec) * 30 + frame - 2 * (minutes - Math.floor(minutes / 10))
  return ((frames + late) * 1000) / rate
}
