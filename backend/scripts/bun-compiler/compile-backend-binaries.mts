#!/usr/bin/env bun
// Compiles the backend entrypoints into standalone Bun executables for the backend images.
// Runs under Bun (`bun backend/scripts/bun-compiler/compile-backend-binaries.mts <out>`);
// development and tests keep running the TypeScript sources under Node.
import { mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { copySharedLibraries, REPO_ROOT, runtimeFiles } from './compile-runtime-files.mts'
import { assertInstalledUndici, type BundleInputs } from './compile-undici.mts'

// CPU-only native code (sharp, vurst-ai) stays out of the lightweight api and worker-io closures.
export const CPU_ONLY_MODULES =
  /\/node_modules\/(?:sharp|@img\/sharp-[^/]+|@jongleberry\/vurst-ai(?:-[^/]+)?)\//

const BACKEND_BINARIES = [
  {
    name: 'api',
    entry: 'backend/entrypoints/api/executable.mts',
    excludes: CPU_ONLY_MODULES,
  },
  {
    name: 'worker-io',
    entry: 'backend/entrypoints/worker-io/executable.mts',
    excludes: CPU_ONLY_MODULES,
  },
  {
    name: 'worker-cpu',
    entry: 'backend/entrypoints/worker-cpu/executable.mts',
    excludes: null,
  },
] as const

// playwright-core lazily requires its optional BiDi bundle.
const OPTIONAL_UNRESOLVED_IMPORTS = ['chromium-bidi', 'chromium-bidi/*']

type BunBuildResult = {
  success: boolean
  logs: unknown[]
  outputs: { path: string }[]
  metafile?: { inputs: BundleInputs }
}
type BunBuild = (config: {
  entrypoints: string[]
  target?: 'bun'
  outdir?: string
  naming?: string
  external?: string[]
  define?: Record<string, string>
  sourcemap?: 'linked' | 'none'
  metafile?: boolean
  compile?: {
    outfile: string
    assets?: string[]
    autoloadDotenv?: boolean
    autoloadBunfig?: boolean
    aot?: boolean
  }
}) => Promise<BunBuildResult>

function bunBuild(config: Parameters<BunBuild>[0]): Promise<BunBuildResult> {
  return (globalThis as unknown as { Bun: { build: BunBuild } }).Bun.build(config)
}

export async function buildExecutable(
  entry: string,
  outfile: string,
  assets: string[],
): Promise<BunBuildResult> {
  const result = await bunBuild({
    target: 'bun',
    // Bun.build inlines `process.env.NODE_ENV` ("development" unless set); keep it a run-time
    // read so the deployed environment, not the build, decides.
    define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
    external: OPTIONAL_UNRESOLVED_IMPORTS,
    entrypoints: [entry],
    sourcemap: 'linked',
    metafile: true,
    // Like Node, take configuration only from the process environment.
    compile: {
      outfile,
      assets,
      autoloadDotenv: false,
      autoloadBunfig: false,
      // Compile the JavaScript to machine code at build time: faster startup, less memory. It
      // also keeps each module at its repository path, where `import.meta`-relative reads of the
      // embedded assets expect it.
      aot: true,
    },
  })
  for (const log of result.logs) console.error(log)
  if (!result.success) throw new Error(`bun build failed for ${entry}`)
  return result
}

// Reads the bundle's inputs from the metafile: an `aot` build embeds its source map and writes
// no `.map` file.
export function assertBundleInputs(
  outfile: string,
  result: Pick<BunBuildResult, 'metafile'>,
  excludes: RegExp | null,
): void {
  const name = basename(outfile)
  if (!result.metafile) throw new Error(`bun build wrote no metafile for ${name}`)
  assertInstalledUndici(name, result.metafile.inputs)
  if (!excludes) return
  const included = Object.keys(result.metafile.inputs).filter(input => excludes.test(`/${input}`))
  if (included.length > 0) {
    throw new Error(`${name} bundles CPU-only modules: ${included.slice(0, 5).join(', ')}`)
  }
}

async function compileBackendBinaries(outDir: string): Promise<void> {
  const assets = runtimeFiles()
  mkdirSync(outDir, { recursive: true })
  copySharedLibraries(outDir)
  for (const binary of BACKEND_BINARIES) {
    const outfile = join(outDir, binary.name)
    const result = await buildExecutable(join(REPO_ROOT, binary.entry), outfile, assets)
    assertBundleInputs(outfile, result, binary.excludes)
  }
}

if (import.meta.main) {
  const [outDir] = process.argv.slice(2)
  if (!outDir) throw new Error('usage: compile-backend-binaries.mts <out-dir>')
  await compileBackendBinaries(resolve(outDir))
}
