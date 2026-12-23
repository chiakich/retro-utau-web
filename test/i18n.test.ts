import { globSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parseSync } from 'vite'
import { WORDS } from '../src/locales'

type Node = { type?: string; [k: string]: unknown }
const HAN = /[\u4e00-\u9fff]/
// Language names, a font probe, and data that is Japanese in every language.
const PLAIN = new Set(['中文', '日本語', '語言 / Language', 'あ歌R'])

const used = new Set<string>()
const bare: string[] = []
for (const file of globSync('src/**/*.{ts,tsx}')) {
  if (/locales\.ts|demo\.ts|batlog\.ts/.test(file)) continue
  const walk = (n: Node | Node[]) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (n.type === 'TaggedTemplateExpression' && (n.tag as Node).name === 'tr') {
      const quasi = n.quasi as { quasis: { value: { cooked: string } }[]; expressions: Node[] }
      used.add(quasi.quasis.map((q) => q.value.cooked).reduce((s, p, i) => `${s}{${i - 1}}${p}`))
      return walk(quasi.expressions)
    }
    const text = n.type === 'TemplateElement' ? (n.value as { cooked: string }).cooked : n.type === 'Literal' || n.type === 'JSXText' ? n.value : undefined
    if (typeof text === 'string' && HAN.test(text) && !PLAIN.has(text)) bare.push(`${file}: ${text}`)
    Object.values(n).forEach((v) => walk(v as Node))
  }
  walk(parseSync(file, readFileSync(file, 'utf8')).program as unknown as Node)
}

test('every interface text is translated, and no translation is left over', () => {
  expect(bare).toEqual([])
  expect([...used].filter((k) => !WORDS[k])).toEqual([])
  expect(Object.keys(WORDS).filter((k) => !used.has(k))).toEqual([])
})

test('translations keep their placeholders', () => {
  const holes = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join()
  for (const [k, words] of Object.entries(WORDS)) for (const w of words) expect(holes(w), k).toBe(holes(k))
})
