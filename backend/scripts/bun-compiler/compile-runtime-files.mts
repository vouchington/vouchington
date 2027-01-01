// Files the compiled executables read at run time: embedded data files and the shared
// libraries the image installs beside them.
import { copyFileSync, globSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

export const REPO_ROOT = resolve(import.meta.dirname, '../../..')

// Files read at run time through `import.meta`-relative paths. The migration runners list the
// fixed and config-driven folders by name, but run their `.mts` files from modules compiled into
// the program (`FIXED_MIGRATION_MODULES`, `config-driven-generators.mts`), never by path.
const RUNTIME_FILE_GLOBS = [
  'backend/**/scripts/*.lua',
  'backend/services/**/*.sql',
  'backend/data-stores/psql/migrations/*.{sql,mts}',
  'backend/data-stores/psql/views/*.sql',
  'backend/data-stores/psql/config-driven/*.{sql,mts}',
  'node_modules/.pnpm/@libpg-query+parser@*/node_modules/@libpg-query/parser/wasm/libpg-query.wasm',
]
const RUNTIME_FILE_EXCLUDES = ['**/node_modules/**/backend/**', '**/*.test.mts', '**/*.d.mts']

/** Absolute paths of the files to embed; an executable keeps each one at its repository path. */
export function runtimeFiles(): string[] {
  return RUNTIME_FILE_GLOBS.flatMap(pattern => {
    const files = globSync(pattern, { cwd: REPO_ROOT, exclude: RUNTIME_FILE_EXCLUDES })
    if (files.length === 0) throw new Error(`No runtime files matched ${pattern}`)
    return files.map(file => join(REPO_ROOT, file))
  })
}

// The workers whose sharp is embedded. libvips must be the copy their sharp links against, not
// any copy in the store: a tool such as miniflare can pin another sharp, and with it another libvips.
const SHARP_WORKSPACES = ['backend/workers/content-analysis', 'backend/workers/image-uploads']

/** The distinct `lib` directories of the libvips packages the embedded workers' sharp loads. */
export function sharpLibvipsDirs(platform: string, repoRoot = REPO_ROOT): string[] {
  const dirs = SHARP_WORKSPACES.map(workspace => {
    const sharp = createRequire(join(repoRoot, workspace, 'package.json')).resolve('sharp')
    const libvips = createRequire(sharp).resolve(`@img/sharp-libvips-${platform}/package`)
    return join(dirname(libvips), 'lib')
  })
  return [...new Set(dirs)]
}

export function copySharedLibraries(outDir: string): void {
  const platform = `${process.platform}-${process.arch}`
  const [libvipsDir, ...otherLibvipsDirs] = sharpLibvipsDirs(platform)
  if (libvipsDir === undefined || otherLibvipsDirs.length > 0) {
    throw new Error(
      `Expected the embedded workers to share one libvips; found: ${[libvipsDir, ...otherLibvipsDirs].join(', ')}`,
    )
  }
  // Embedded sharp loads libvips from the image's LD_LIBRARY_PATH.
  const libraries = globSync('libvips-cpp.so.*', { cwd: libvipsDir })
  if (libraries.length !== 1) {
    throw new Error(`Expected one libvips-cpp library; found: ${libraries.join(', ') || 'none'}`)
  }
  const library = libraries[0]!
  mkdirSync(join(outDir, 'lib'), { recursive: true })
  copyFileSync(join(libvipsDir, library), join(outDir, 'lib', library))
}
