// Decides whether a change to pnpm-lock.yaml alone changes what one area deploys. Compares the
// packages pnpm resolves for the area at the last deployed commit and at the tested one, and writes
// `changed` to GITHUB_OUTPUT. Any failure exits non-zero without an output; the workflows then keep
// the path filter's answer, which deploys.
// Inputs (environment): AREA, BASE, HEAD, GITHUB_OUTPUT. Both commits must be in the local clone.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Dependencies = Record<string, Dependency>
type Dependency = {
  version: string
  path: string
  deduped?: true
  dependencies?: Dependencies
  optionalDependencies?: Dependencies
}
type ListedPackage = {
  name: string
  dependencies?: Dependencies
  optionalDependencies?: Dependencies
  devDependencies?: Dependencies
}

// `tools` are the dev dependencies that write the artifact; a new version can change its bytes.
const AREAS: Record<string, { name: string; tools: 'all' | string[] }[]> = {
  'cloudflare-worker': [{ name: '@voucha/cloudflare-worker', tools: ['wrangler'] }],
  lambdas: [{ name: '@lambdas/image-resize', tools: ['esbuild'] }],
  storybook: [
    { name: 'web', tools: 'all' },
    { name: '@voucha/cloudflare-worker', tools: ['esbuild'] },
  ],
  docs: [{ name: '@voucha/ci', tools: [] }],
}

const childrenOf = (entry: Pick<Dependency, 'dependencies' | 'optionalDependencies'>) => [
  ...Object.entries(entry.dependencies ?? {}),
  ...Object.entries(entry.optionalDependencies ?? {}),
]

/**
 * Every dependency link reachable from `roots`, as `parent > name@version path`. A list of packages
 * alone would miss a dependency that moves between two versions the area already resolves.
 */
function reachable(listed: ListedPackage, roots: [string, Dependency][]): Set<string> {
  // pnpm expands a repeated package once, anywhere in the listing, and marks the others `deduped`.
  const expanded = new Map<string, Dependency>()
  const pending = [...childrenOf(listed), ...Object.entries(listed.devDependencies ?? {})]
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    if (!entry[1].deduped) expanded.set(entry[1].path, entry[1])
    pending.push(...childrenOf(entry[1]))
  }
  const found = new Set<string>()
  const visited = new Set<string>()
  const queue = roots.map(root => ({ parent: listed.name, entry: root }))
  for (let link = queue.pop(); link; link = queue.pop()) {
    const [name, dependency] = link.entry
    found.add(`${link.parent} > ${name}@${dependency.version} ${dependency.path}`)
    if (visited.has(dependency.path)) continue
    visited.add(dependency.path)
    const full = expanded.get(dependency.path)
    if (!full) throw new Error(`pnpm did not expand ${name}@${dependency.version}`)
    queue.push(...childrenOf(full).map(entry => ({ parent: dependency.path, entry })))
  }
  return found
}

function resolvedDependencies(area: string, commit: string, root: string): string {
  const packages = AREAS[area]
  if (!packages) throw new Error(`no packages are declared for area ${area}`)
  const directory = join(root, commit)
  mkdirSync(directory)
  const manifests = execFileSync(
    'git',
    ['archive', commit, '--', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', ':(glob)**/package.json'],
    { maxBuffer: 256 * 1024 * 1024 },
  )
  execFileSync('tar', ['-x', '-C', directory], { input: manifests })
  const found = new Set<string>()
  for (const { name, tools } of packages) {
    const output = execFileSync(
      'pnpm',
      ['--filter', name, 'list', '--depth', 'Infinity', '--json', '--lockfile-only'],
      { cwd: directory, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
    )
    const listed = (JSON.parse(output) as ListedPackage[]).find(entry => entry.name === name)
    if (!listed) throw new Error(`pnpm listed no package ${name} at ${commit}`)
    const development = Object.entries(listed.devDependencies ?? {}).filter(
      ([tool]) => tools === 'all' || tools.includes(tool),
    )
    if (tools !== 'all' && development.length !== tools.length)
      throw new Error(`${name} at ${commit} does not declare every one of: ${tools.join(', ')}`)
    for (const entry of reachable(listed, [...childrenOf(listed), ...development])) found.add(entry)
  }
  if (found.size === 0) throw new Error(`pnpm resolved no dependencies for ${area} at ${commit}`)
  // Paths are inside the extracted directory, which differs per commit.
  return [...found]
    .map(entry => entry.replaceAll(directory, ''))
    .toSorted()
    .join('\n')
}

const { AREA: area, BASE: base, HEAD: head, GITHUB_OUTPUT: outputPath } = process.env
if (!area || !base || !head || !outputPath)
  throw new Error('AREA, BASE, HEAD and GITHUB_OUTPUT are required')
const root = mkdtempSync(join(tmpdir(), 'area-dependencies-'))
try {
  const changed = resolvedDependencies(area, base, root) !== resolvedDependencies(area, head, root)
  console.log(`${area} dependencies ${changed ? 'changed' : 'are the same'} since ${base}.`)
  appendFileSync(outputPath, `changed=${changed}\n`)
} finally {
  rmSync(root, { recursive: true, force: true })
}
