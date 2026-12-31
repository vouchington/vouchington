import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const script = resolve('.github/workflows/deploy-gate/area-dependencies.mts')
const areas = ['cloudflare-worker', 'lambdas', 'storybook', 'docs']
const NEW_VERSION = '999.0.0'

type Resolution = { version: string }
type Lockfile = {
  importers: Record<string, Record<string, Record<string, Resolution>>>
  packages: Record<string, unknown>
  snapshots: Record<string, Record<string, Record<string, string>>>
}

let repository: string
let deployed: string
let deployedLockfile: Lockfile

const git = (...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=test',
      '-c',
      'user.email=tests+area-dependencies@voucha.ai',
      '-C',
      repository,
      ...args,
    ],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  ).trim()

/** Commits the lockfile with every resolution of `name` moved to a new version. */
function commitUpgrade(name: string): string {
  git('checkout', '--quiet', '--detach', deployed)
  const lockfile = structuredClone(deployedLockfile)
  const moved = (key: string) =>
    key.startsWith(`${name}@`) ? key.replace(/^(.[^@]*@)[^(]+/u, `$1${NEW_VERSION}`) : key
  const movedVersion = (dependency: string, version: string) =>
    dependency === name ? version.replace(/^[^(]+/u, NEW_VERSION) : version
  for (const groups of Object.values(lockfile.importers))
    for (const group of Object.values(groups))
      for (const [dependency, resolution] of Object.entries(group))
        if (resolution.version) resolution.version = movedVersion(dependency, resolution.version)
  for (const section of ['packages', 'snapshots'] as const)
    lockfile[section] = Object.fromEntries(
      Object.entries(lockfile[section]).map(([key, value]) => [moved(key), value]),
    ) as never
  for (const snapshot of Object.values(lockfile.snapshots))
    for (const field of ['dependencies', 'optionalDependencies'])
      for (const [dependency, version] of Object.entries(snapshot[field] ?? {}))
        snapshot[field]![dependency] = movedVersion(dependency, version)
  // JSON is YAML, and writing it is much faster for a lockfile of this size.
  writeFileSync(join(repository, 'pnpm-lock.yaml'), JSON.stringify(lockfile))
  git('commit', '--quiet', '--all', '--message', `upgrade ${name}`)
  return git('rev-parse', 'HEAD')
}

/** Runs the script as the workflow does; `output` is what it left for the workflow to read. */
async function compare(area: string, base: string, head: string) {
  const outputPath = join(repository, '.git', `output-${area}`)
  writeFileSync(outputPath, '')
  const error = await promisify(execFile)(process.execPath, [script], {
    cwd: repository,
    env: { ...process.env, AREA: area, BASE: base, HEAD: head, GITHUB_OUTPUT: outputPath },
  }).then(() => null, String)
  return { error, output: readFileSync(outputPath, 'utf8') }
}

// Uses this repository's own manifests and lockfile, so a renamed package or a build tool that an
// area no longer declares fails here instead of quietly deploying on every lockfile change.
describe('area dependency comparison', () => {
  beforeAll(() => {
    repository = mkdtempSync(join(tmpdir(), 'area-dependencies-test-'))
    const manifests = execFileSync(
      'git',
      ['ls-files', '-z', '--', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', ':(glob)**/package.json'],
      { encoding: 'utf8' },
    )
    execFileSync('cp', ['--parents', '-t', repository, ...manifests.split('\0').filter(Boolean)])
    execFileSync('git', ['init', '--quiet', repository])
    git('add', '--all')
    git('commit', '--quiet', '--message', 'deployed')
    deployed = git('rev-parse', 'HEAD')
    deployedLockfile = parse(readFileSync('pnpm-lock.yaml', 'utf8')) as Lockfile
  })

  afterAll(() => rmSync(repository, { recursive: true, force: true }))

  it.each([
    ['a dependency of the Worker', 'isbot', ['cloudflare-worker', 'storybook']],
    ['the tool that bundles the Worker', 'wrangler', ['cloudflare-worker', 'storybook']],
    ['a transitive dependency of the image Lambda', '@shuding/opentype.js', ['lambdas']],
    ['a dev dependency of the web app', 'storybook', ['storybook']],
    ['the docs renderer', 'remark-rehype', ['docs']],
    ['a backend-only dependency', 'mailparser', []],
  ])('after an upgrade of %s (%s) deploys %j', async (_case, name, expected) => {
    const upgraded = commitUpgrade(name)
    const results = await Promise.all(areas.map(area => compare(area, deployed, upgraded)))

    expect(results).toEqual(
      areas.map(area => ({ error: null, output: `changed=${expected.includes(area)}\n` })),
    )
  })

  it.each([
    ['the deployed commit is missing', 'lambdas', '0'.repeat(40), 'git archive'],
    ['the area declares no packages', 'articles', 'HEAD', 'no packages are declared'],
  ])('leaves no output when %s, so the area deploys', async (_case, area, base, message) => {
    expect(await compare(area, base, deployed)).toEqual({
      error: expect.stringContaining(message),
      output: '',
    })
  })
})
