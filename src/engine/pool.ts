import { options } from '../state/options'
import type { ResampleRequest, ResampleResult } from './resampler'
import type { WorkerReply } from './worker'

interface Task {
  id: number
  req: ResampleRequest
  resolve: (r: ResampleResult) => void
  reject: (e: Error) => void
}

const queue: Task[] = []
const idle: Worker[] = []
const running = new Map<Worker, Task>()
let spawned = 0
let nextId = 1

function spawn() {
  spawned++
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<WorkerReply>) => {
    const task = running.get(w)
    running.delete(w)
    idle.push(w)
    if (e.data.result) task?.resolve(e.data.result)
    else task?.reject(new Error(e.data.error))
    pump()
  }
  w.onerror = (e) => {
    running.get(w)?.reject(new Error(e.message || 'worker error'))
    running.delete(w)
    w.terminate()
    spawned--
    pump()
  }
  return w
}

function pump() {
  const { workers } = options()
  while (idle.length && spawned > workers) {
    idle.pop()!.terminate()
    spawned--
  }
  while (queue.length && running.size < workers && (idle.length || spawned < workers)) {
    const w = idle.pop() ?? spawn()
    const task = queue.shift()!
    running.set(w, task)
    w.postMessage({ id: task.id, req: task.req })
  }
}

export function runResampler(req: ResampleRequest, signal?: AbortSignal): Promise<ResampleResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'))
    const task: Task = { id: nextId++, req, resolve, reject }
    queue.push(task)
    signal?.addEventListener('abort', () => {
      const i = queue.indexOf(task)
      if (i >= 0) queue.splice(i, 1)
      reject(new DOMException('aborted', 'AbortError'))
    }, { once: true })
    pump()
  })
}
