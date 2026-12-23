import { create } from 'zustand'
import { parsePlugin } from '../core/plugin'

export interface Plugin {
  id: string
  name: string
  source: string
}

const KEY = 'retro-utau.plugins'

function load(): Plugin[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

export const usePlugins = create<{ list: Plugin[] }>(() => ({ list: load() }))

function store(list: Plugin[]) {
  // Throws when the quota is used up; the caller tells the user.
  localStorage.setItem(KEY, JSON.stringify(list))
  usePlugins.setState({ list })
}

/** Adds a plugin; one with the same id, or the same name, is replaced. */
export function savePlugin(source: string, fallbackName: string, id?: string): Plugin {
  const name = parsePlugin(source).name || fallbackName
  const { list } = usePlugins.getState()
  const at = list.findIndex((p) => (id ? p.id === id : p.name === name))
  const plugin = { id: id ?? list[at]?.id ?? crypto.randomUUID(), name, source }
  store(at < 0 ? [...list, plugin] : list.with(at, plugin))
  return plugin
}

export const removePlugin = (id: string) => store(usePlugins.getState().list.filter((p) => p.id !== id))
