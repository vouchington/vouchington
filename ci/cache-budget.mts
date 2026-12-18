import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const GIB = 1024 ** 3
// Give downstream jobs a full sweep interval to restore their exact run's entry.
const RUN_GRACE_MS = 6 * 60 * 60 * 1000
const RUN_KEY =
  /(?:^|[-_:/.])(?:[a-f\d]{40}|\d{9,16}|(?:run(?:[-_]?id)?|attempt)[-_:]?\d+|sha[-_:]?[a-f\d]{7,40})(?=$|[-_:/.])/iu
type Cache = { id: number; key: string; ref: string; created_at: string; size_in_bytes: number }
type Page = { actions_caches: Cache[] }

function family(key: string): string {
  // Web runtimes append run and attempt after the SHA. Seed keys end in hash-date-hash.
  return key
    .replace(/-(?:[a-f\d]{40}-\d+|\d{9,16})-\d+$/iu, '')
    .replace(/(?:-(?:[a-f\d]{7,64}|\d{4}-\d{2}-\d{2}))+$/iu, '')
}

function totals(entries: Cache[]) {
  return {
    count: entries.length,
    bytes: entries.reduce((sum, cache) => sum + cache.size_in_bytes, 0),
  }
}

export function planCaches(pages: Page[], now = Date.now()) {
  const inventory = new Map(
    pages.flatMap(page => page.actions_caches.map(cache => [cache.id, cache] as const)),
  )
  const entries = [...inventory.values()]
  const seen = new Set<string>()
  const remove: number[] = []
  for (const cache of entries.toSorted(
    (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id,
  )) {
    if (cache.ref !== 'refs/heads/main') continue
    const name = family(cache.key)
    const eligible = !RUN_KEY.test(cache.key) || Date.parse(cache.created_at) < now - RUN_GRACE_MS
    if (seen.has(name) && eligible) {
      remove.push(cache.id)
      inventory.delete(cache.id)
    }
    seen.add(name)
  }
  const remaining = [...inventory.values()]
  const oversized = remaining.filter(cache => cache.size_in_bytes > GIB)
  const after = totals(remaining)
  return {
    remove,
    before: totals(entries),
    after,
    oversized,
    overBudget: oversized.length > 0 || after.bytes > 5 * GIB,
  }
}

export function writePlan(directory: string, pages: Page[]): boolean {
  const { remove, ...report } = planCaches(pages)
  const json = JSON.stringify(report, null, 2)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'report.json'), `${json}\n`)
  writeFileSync(join(directory, 'delete.txt'), remove.map(id => `${id}\n`).join(''))
  console.log('Cache usage before and projected after pruning', json)
  return report.overBudget
}

if (import.meta.main) {
  const directory = process.argv[2]
  if (!directory) throw new Error('Expected output directory')
  const raw = execFileSync(
    'gh',
    [
      'api',
      '--paginate',
      '--slurp',
      '--method',
      'GET',
      'repos/{owner}/{repo}/actions/caches',
      '-F',
      'per_page=100',
    ],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  )
  if (writePlan(directory, JSON.parse(raw) as Page[])) {
    console.error('Cache budget exceeded (1 GiB per entry, 5 GiB total)')
    process.exitCode = 1
  }
}
