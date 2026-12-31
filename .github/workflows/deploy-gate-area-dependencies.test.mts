import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  lockfileVersion: string
  importers: Record<string, Record<string, Record<string, Resolution>>>
  packages: Record<string, unknown>
  snapshots: Record<string, Record<string, Record<string, string>>>
}

let repository: string
let deployed: string
let deployedLockfile: Lockfile

const gitIn = (directory: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=test',
      '-c',
      'user.email=tests+area-dependencies@voucha.ai',
      '-C',
      directory,
      ...args,
    ],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  ).trim()
const git = (...args: string[]) => gitIn(repository, ...args)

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
async function compare(area: string, base: string, head: string, directory = repository) {
  const outputPath = join(directory, '.git', `output-${area}`)
  writeFileSync(outputPath, '')
  const error = await promisify(execFile)(process.execPath, [script], {
    cwd: directory,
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

  it('deploys when packages swap versions of a dependency the area already resolves', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'area-dependencies-swap-'))
    try {
      const manifest = { name: '@voucha/ci', dependencies: { first: '1.0.0', second: '1.0.0' } }
      mkdirSync(join(workspace, 'ci'))
      writeFileSync(join(workspace, 'package.json'), '{"name":"root"}')
      writeFileSync(join(workspace, 'pnpm-workspace.yaml'), 'packages: [ci]\n')
      writeFileSync(join(workspace, 'ci', 'package.json'), JSON.stringify(manifest))
      gitIn(workspace, 'init', '--quiet')
      const commit = (first: string, second: string) => {
        const direct = { specifier: '1.0.0', version: '1.0.0' }
        const published = { resolution: { integrity: 'sha512-AA==' } }
        const lockfile = {
          lockfileVersion: deployedLockfile.lockfileVersion,
          importers: { '.': {}, ci: { dependencies: { first: direct, second: direct } } },
          packages: {
            'first@1.0.0': published,
            'second@1.0.0': published,
            'shared@1.0.0': published,
            'shared@2.0.0': published,
          },
          snapshots: {
            'first@1.0.0': { dependencies: { shared: first } },
            'second@1.0.0': { dependencies: { shared: second } },
            'shared@1.0.0': {},
            'shared@2.0.0': {},
          },
        }
        writeFileSync(join(workspace, 'pnpm-lock.yaml'), JSON.stringify(lockfile))
        gitIn(workspace, 'add', '--all')
        gitIn(workspace, 'commit', '--quiet', '--allow-empty', '--message', `${first} ${second}`)
        return gitIn(workspace, 'rev-parse', 'HEAD')
      }
      const before = commit('1.0.0', '2.0.0')
      const same = commit('1.0.0', '2.0.0')
      const swapped = commit('2.0.0', '1.0.0')

      expect(await compare('docs', before, same, workspace)).toEqual({
        error: null,
        output: 'changed=false\n',
      })
      expect(await compare('docs', before, swapped, workspace)).toEqual({
        error: null,
        output: 'changed=true\n',
      })
    } finally {
      rmSync(workspace, { recursive: true, force: true })
    }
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
