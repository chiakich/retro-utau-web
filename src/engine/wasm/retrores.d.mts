export interface RetroresModule {
  FS: {
    writeFile(path: string, data: Uint8Array): void
    readFile(path: string): Uint8Array<ArrayBuffer>
  }
  callMain(args: string[]): number
}

export default function createRetrores(options: {
  print?: (s: string) => void
  printErr?: (s: string) => void
  instantiateWasm?: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => object
}): Promise<RetroresModule>
