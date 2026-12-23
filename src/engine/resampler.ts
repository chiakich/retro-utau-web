import createRetrores from './wasm/retrores.mjs'

export interface ResampleRequest {
  wav: Uint8Array
  frq?: Uint8Array
  args: string[]
}

export interface ResampleResult {
  wav: Uint8Array
  /** Pitch table the resampler had to make, to be kept for next time. */
  frq?: Uint8Array
}

/** One fresh instance per note, like one resampler.exe per note: main() leaks and seeds its noise once. */
export async function resample(module: WebAssembly.Module, req: ResampleRequest): Promise<ResampleResult> {
  let log = ''
  const rt = await createRetrores({
    print: () => {},
    printErr: (s: string) => (log += `${s}\n`),
    instantiateWasm(imports, done) {
      WebAssembly.instantiate(module, imports).then((instance) => done(instance, module))
      return {}
    },
  })
  rt.FS.writeFile('/in.wav', req.wav)
  if (req.frq) rt.FS.writeFile('/in_wav.frq', req.frq)
  const code = rt.callMain(['/in.wav', '/out.wav', ...req.args])
  if (code) throw new Error(log.trim() || `resampler exit code ${code}`)
  const wav = rt.FS.readFile('/out.wav')
  const madeFrq = !req.frq || req.args[2].includes('G')
  return { wav, frq: madeFrq ? rt.FS.readFile('/in_wav.frq') : undefined }
}
