#!/usr/bin/env bun
// Compiles the backend entrypoints into standalone Bun executables for the backend images.
// Runs under Bun (`bun backend/scripts/build/compile-backend-binaries.mts <out>`);
// development and tests keep running the TypeScript sources under Node.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { copySharedLibraries, stageRuntimeFiles } from './compile-runtime-files.mts'
import {
  EMBEDDED_ROOT_NAME,
  REPO_ROOT,
  sourceRewritePlugin,
  type BunPlugin,
} from './compile-source-rewrites.mts'

// CPU-only native code (sharp, vurst-ai) stays out of the lightweight api and worker-io closures.
export const CPU_ONLY_MODULES =
  /\/node_modules\/(?:sharp|@img\/sharp-[^/]+|@jongleberry\/vurst-ai(?:-[^/]+)?)\//

// `aot` compiles the executable's JavaScript to machine code at build time. worker-cpu stays on
// the JIT until its native addons (sharp, vurst-ai's ONNX Runtime) are measured under AOT.
const BACKEND_BINARIES = [
  {
    name: 'api',
    entry: 'backend/entrypoints/api/executable.mts',
    excludes: CPU_ONLY_MODULES,
    aot: true,
  },
  {
    name: 'worker-io',
    entry: 'backend/entrypoints/worker-io/executable.mts',
    excludes: CPU_ONLY_MODULES,
    aot: true,
  },
  {
    name: 'worker-cpu',
    entry: 'backend/entrypoints/worker-cpu/executable.mts',
    excludes: null,
    aot: false,
  },
] as const

// playwright-core lazily requires its optional BiDi bundle.
const OPTIONAL_UNRESOLVED_IMPORTS = ['chromium-bidi', 'chromium-bidi/*']

type BunBuildResult = {
  success: boolean
  logs: unknown[]
  outputs: { path: string }[]
  metafile?: { inputs: Record<string, unknown> }
}
type BunBuild = (config: {
  entrypoints: string[]
  target?: 'bun'
  outdir?: string
  naming?: string
  external?: string[]
  define?: Record<string, string>
  plugins?: BunPlugin[]
  sourcemap?: 'linked' | 'none'
  metafile?: boolean
  compile?: {
    outfile: string
    assets?: string[]
    autoloadDotenv?: boolean
    autoloadBunfig?: boolean
    aot?: boolean
    aotAllowCodeFromDisk?: boolean
  }
}) => Promise<BunBuildResult>

function bunBuild(config: Parameters<BunBuild>[0]): Promise<BunBuildResult> {
  return (globalThis as unknown as { Bun: { build: BunBuild } }).Bun.build(config)
}

async function build(config: Parameters<BunBuild>[0]): Promise<BunBuildResult> {
  const result = await bunBuild({
    target: 'bun',
    // Bun.build inlines `process.env.NODE_ENV` ("development" unless set); keep it a run-time
    // read so the deployed environment, not the build, decides.
    define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
    external: OPTIONAL_UNRESOLVED_IMPORTS,
    plugins: [sourceRewritePlugin],
    ...config,
  })
  for (const log of result.logs) console.error(log)
  if (!result.success) throw new Error(`bun build failed for ${config.entrypoints.join(', ')}`)
  return result
}

// Reads the bundle's inputs from the metafile: an `aot` build embeds its source map and writes
// no `.map` file.
export function assertClosureExcludes(
  outfile: string,
  result: Pick<BunBuildResult, 'metafile'>,
  excludes: RegExp | null,
): void {
  if (!excludes) return
  if (!result.metafile) throw new Error(`bun build wrote no metafile for ${basename(outfile)}`)
  const included = Object.keys(result.metafile.inputs).filter(input => excludes.test(`/${input}`))
  if (included.length > 0) {
    throw new Error(
      `${basename(outfile)} bundles CPU-only modules: ${included.slice(0, 5).join(', ')}`,
    )
  }
}

async function compileBackendBinaries(outDir: string): Promise<void> {
  const workDir = mkdtempSync(join(tmpdir(), 'voucha-compile-'))
  try {
    const stagingRoot = join(workDir, EMBEDDED_ROOT_NAME)
    await stageRuntimeFiles(stagingRoot, async (entry, outdir) => {
      const [output] = (await build({ entrypoints: [entry], outdir })).outputs
      if (!output) throw new Error(`bun build produced no output for ${entry}`)
      return output.path
    })
    mkdirSync(outDir, { recursive: true })
    copySharedLibraries(outDir)
    for (const binary of BACKEND_BINARIES) {
      const outfile = join(outDir, binary.name)
      const result = await build({
        entrypoints: [join(REPO_ROOT, binary.entry)],
        sourcemap: 'linked',
        metafile: true,
        // Like Node, take configuration only from the process environment.
        compile: {
          outfile,
          assets: [stagingRoot],
          autoloadDotenv: false,
          autoloadBunfig: false,
          aot: binary.aot,
          // The staged TypeScript migrations are imported by path from the embedded files at run
          // time, which `aot` refuses unless code outside the compiled program may load.
          aotAllowCodeFromDisk: binary.aot,
        },
      })
      assertClosureExcludes(outfile, result, binary.excludes)
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const [outDir] = process.argv.slice(2)
  if (!outDir) throw new Error('usage: compile-backend-binaries.mts <out-dir>')
  await compileBackendBinaries(resolve(outDir))
}
