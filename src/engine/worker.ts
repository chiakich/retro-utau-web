import wasmUrl from './wasm/retrores.wasm?url'
import { resample, type ResampleRequest, type ResampleResult } from './resampler'

export interface WorkerReply {
  id: number
  result?: ResampleResult
  error?: string
}

let module: Promise<WebAssembly.Module> | undefined

self.onmessage = async (e: MessageEvent<{ id: number; req: ResampleRequest }>) => {
  const { id, req } = e.data
  let reply: WorkerReply
  try {
    // Not compileStreaming: static hosts do not always send application/wasm.
    module ??= fetch(wasmUrl).then(async (r) => WebAssembly.compile(await r.arrayBuffer()))
    reply = { id, result: await resample(await module, req) }
  } catch (err) {
    reply = { id, error: err instanceof Error ? err.message : String(err) }
  }
  self.postMessage(reply)
}
