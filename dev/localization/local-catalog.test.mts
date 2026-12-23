import {
  cpSync,
  existsSync,
  mkdtempDisposableSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { CatalogSnapshot } from './fixtures/local-catalog-manifests.mts'
import { localCatalogPaths } from './local-catalog.mts'

const WORKTREE_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const LOCAL_CATALOG_CLI = fileURLToPath(new URL('./local-catalog.mts', import.meta.url))
const MANIFEST_PROBE = fileURLToPath(
  new URL('./fixtures/local-catalog-manifests.mts', import.meta.url),
)

// `node` by name: the catalog CLI and its probe register Node module hooks (registerHooks).
function runLocalCatalogCli(cwd: string, root: string, script = LOCAL_CATALOG_CLI) {
  return execFileSync('node', [script, '--worktree-root', root], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 10_000,
  }).trim()
}

function populateWorktreeFixture(root: string) {
  mkdirSync(join(root, 'web'))
  cpSync(
    join(WORKTREE_ROOT, 'localization/normalized-fixture'),
    join(root, 'localization/catalog'),
    {
      recursive: true,
    },
  )
}

describe('ensureLocalLocalizationCatalog', () => {
  it('uses the owning worktree catalog and artifact from a subdirectory', () => {
    using fixture = mkdtempDisposableSync(join(tmpdir(), 'localization-worktree-'))
    const root = fixture.path
    populateWorktreeFixture(root)

    const output = runLocalCatalogCli(join(root, 'web'), root)

    expect(output).toBe(join(root, '.local', 'localization', 'catalog.sqlite'))
    expect(existsSync(output)).toBe(true)
    expect(localCatalogPaths().output).toBe(
      join(WORKTREE_ROOT, '.local', 'localization', 'catalog.sqlite'),
    )
    expect(existsSync(join(root, 'web', '.local', 'localization', 'catalog.sqlite'))).toBe(false)
  })

  it('still prints the catalog path when started through a symlinked directory', () => {
    // Node resolves the main module through realpath, so argv[1] keeps the symlinked spelling
    // that import.meta.url loses (macOS temp directories are such a symlink); a hand-rolled
    // argv[1] guard silently printed nothing here (#778).
    using fixture = mkdtempDisposableSync(join(tmpdir(), 'localization-worktree-'))
    const root = fixture.path
    populateWorktreeFixture(root)
    const linkedDirectory = join(root, 'linked-localization')
    symlinkSync(dirname(LOCAL_CATALOG_CLI), linkedDirectory)

    const output = runLocalCatalogCli(root, root, join(linkedDirectory, 'local-catalog.mts'))

    expect(output).toBe(localCatalogPaths(root).output)
  })

  it('rebuilds with a new revision hash when either PACKAGE_MANIFESTS file changes', () => {
    using fixture = mkdtempDisposableSync(join(tmpdir(), 'localization-worktree-'))
    const root = fixture.path
    populateWorktreeFixture(root)
    const output = localCatalogPaths(root).output
    const packagesRoot = join(root, 'packages')
    const localizationDir = join(packagesRoot, 'localization')
    const compilerDir = join(packagesRoot, 'localization-compiler')
    mkdirSync(join(localizationDir, 'dist'), { recursive: true })
    mkdirSync(join(compilerDir, 'dist'), { recursive: true })
    const localizationManifest = join(localizationDir, 'package.json')
    const compilerManifest = join(compilerDir, 'package.json')
    writeFileSync(localizationManifest, '{"name":"@vouchington/localization","version":"0.1.0"}\n')
    writeFileSync(
      compilerManifest,
      '{"name":"@vouchington/localization-compiler","version":"0.1.0"}\n',
    )
    writeFileSync(join(localizationDir, 'dist', 'index.mjs'), 'export {}\n')
    writeFileSync(
      join(compilerDir, 'dist', 'index.mjs'),
      `export * from ${JSON.stringify(import.meta.resolve('@vouchington/localization-compiler'))}\n`,
    )

    // Keep the module-resolution hook and all four compilations in one child process.
    const stdout = execFileSync('node', [MANIFEST_PROBE, root], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    })
    const { initial, unchanged, localizationChanged, compilerChanged } = JSON.parse(stdout) as {
      initial: CatalogSnapshot
      unchanged: CatalogSnapshot
      localizationChanged: CatalogSnapshot
      compilerChanged: CatalogSnapshot
    }
    expect([
      initial.output,
      unchanged.output,
      localizationChanged.output,
      compilerChanged.output,
    ]).toEqual([output, output, output, output])
    expect(unchanged.revision).toBe(initial.revision)
    expect(unchanged.markerRetained).toBe(true)
    expect(localizationChanged.revision).not.toBe(unchanged.revision)
    expect(localizationChanged.markerRetained).toBe(false)
    expect(compilerChanged.revision).not.toBe(localizationChanged.revision)
    expect(compilerChanged.markerRetained).toBe(false)
  })
})
