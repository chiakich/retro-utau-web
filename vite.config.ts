import { createHash } from 'node:crypto'
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Writes a service worker that keeps the app, but not the voicebanks, for use without a network. */
function offline(): Plugin {
  let dir = 'dist'
  return {
    name: 'offline',
    apply: 'build',
    configResolved(c) { dir = c.build.outDir },
    closeBundle() {
      // Every browser that can run this reads woff2, so the woff copies stay out.
      const files = ['index.html', 'icon.svg', 'manifest.webmanifest', 'voices/index.json', ...globSync('assets/*', { cwd: dir }).filter((f) => !f.endsWith('.woff'))].sort()
      const source = readFileSync('scripts/sw.js', 'utf8')
      const hash = createHash('sha256').update(source)
      for (const f of files) hash.update(f).update(readFileSync(join(dir, f)))
      // Some hosts redirect index.html to the folder, and a redirect cannot answer a navigation.
      const list = files.map((f) => (f === 'index.html' ? './' : f))
      writeFileSync(join(dir, 'sw.js'), source.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(list)))
    },
  }
}

/** The licences ask for their text to travel with the built files, which the minifier strips. */
function notices(): Plugin {
  let dir = 'dist'
  const parts = [
    ['Retro UTAU', 'LICENSE'], ['retro-utau-resampler', 'engine/LICENSE'],
    ...['98.css', 'react', 'react-dom', 'scheduler', 'zustand', 'fflate'].map((n) => [n, `node_modules/${n}/LICENSE`]),
    ...globSync('public/licenses/*.txt').sort().map((f) => [f.replace(/^.*[\\/]|-OFL\.txt$/g, ''), f]),
  ]
  return {
    name: 'notices',
    apply: 'build',
    configResolved(c) { dir = c.build.outDir },
    closeBundle() {
      mkdirSync(join(dir, 'licenses'), { recursive: true })
      const text = parts.map(([name, file]) => `${'='.repeat(60)}\n${name}\n${'='.repeat(60)}\n\n${readFileSync(file, 'utf8').trim()}\n`).join('\n\n')
      // Without the mark, a browser may guess another encoding for the names in it.
      writeFileSync(join(dir, 'licenses/NOTICES.txt'), `\ufeff${text}`)
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), notices(), offline()],
  worker: { format: 'es' },
  // 98.css has an invalid media query, `@media (not(hover))`; browsers skip it, a strict minifier stops.
  css: { lightningcss: { errorRecovery: true } },
})
