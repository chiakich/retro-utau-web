import type { PluginInput } from '../core/plugin'

const TIMEOUT_MS = 10000

// No network and no storage: an opaque origin, and a policy that the worker inherits.
const FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:"><script>
onmessage = (e) => {
  const port = e.ports[0]
  try {
    const w = new Worker(URL.createObjectURL(new Blob([e.data.code], { type: 'text/javascript' })))
    w.onmessage = (m) => port.postMessage(m.data)
    w.onerror = (m) => { m.preventDefault(); port.postMessage({ error: m.message + (m.lineno ? ' (line ' + m.lineno + ')' : '') }) }
    w.postMessage(e.data.input)
  } catch (err) { port.postMessage({ error: String(err) }) }
}
<\/script>`

const RUNNER = `
;self.onmessage = async (e) => {
  try {
    if (typeof main !== 'function') throw new Error('function main() is missing')
    self.postMessage({ result: await main(e.data) })
  } catch (err) { self.postMessage({ error: String((err && err.message) || err) }) }
}`

/** Runs `main(input)` of a plugin away from the page; it can only compute and answer. */
export function runPlugin(source: string, input: PluginInput, timeout = TIMEOUT_MS): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.style.display = 'none'
    frame.srcdoc = FRAME
    const { port1, port2 } = new MessageChannel()
    const finish = (fn: () => void) => {
      clearTimeout(timer)
      port1.close()
      // Also ends a worker that is stuck in a loop.
      frame.remove()
      fn()
    }
    const timer = setTimeout(() => finish(() => reject(new DOMException('timeout', 'TimeoutError'))), timeout)
    port1.onmessage = (e: MessageEvent<{ result?: unknown; error?: string }>) =>
      finish(() => (e.data.error === undefined ? resolve(e.data.result) : reject(new Error(e.data.error))))
    frame.onload = () => frame.contentWindow!.postMessage({ code: source + RUNNER, input }, '*', [port2])
    document.body.append(frame)
  })
}
