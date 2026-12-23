import { FACTORY, type NoteDefaults } from '../core/defaults'

const KEY = 'retro-utau.defaults'

function load(): NoteDefaults {
  try {
    // `modulation` may have been cleared on purpose, which JSON leaves out.
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return saved ? { ...FACTORY, modulation: undefined, ...saved } : FACTORY
  } catch {
    return FACTORY
  }
}

let current = load()
export const defaults = () => current

export function saveDefaults(d: Partial<NoteDefaults>) {
  current = { ...current, ...d }
  localStorage.setItem(KEY, JSON.stringify(current))
}
