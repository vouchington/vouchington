import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Lines = Map<string, Set<string>>

function records(file: string) {
  return readFileSync(file, 'utf8').split('end_of_record')
}

function lineNumber(entry: string) {
  return entry.slice(3, entry.indexOf(','))
}

// Most Bun records only need a path. Avoid allocating every DA entry until needed.
function sourcePath(record: string) {
  return record.match(/(?:^|\n)SF:([^\n]*)/)?.[1]
}

// A report can contain both producers. Only Vitest writes branch totals, even at zero.
export function coverageSources(files: string[]) {
  const vitestLines = new Map<string, Set<string>>()
  const bun = new Set<string>()
  for (const file of files) {
    for (const record of records(file)) {
      const source = sourcePath(record)
      if (!source) continue
      if (!record.includes('\nBRF:')) {
        if (record.includes('\nDA:')) bun.add(source)
        continue
      }
      const lines = vitestLines.get(source) ?? new Set<string>()
      for (const entry of record.split('\n')) {
        if (entry.startsWith('DA:')) lines.add(lineNumber(entry))
      }
      vitestLines.set(source, lines)
    }
  }
  for (const source of vitestLines.keys()) bun.delete(source)
  return { vitestLines, bunOnly: bun }
}

// The provider runs without tests. Its temporary report is never execution evidence.
export async function withV8Report<T>(
  include: string[],
  read: (file: string) => T,
  exclude?: string[],
) {
  const { createVitest } = await import('vitest/node')
  using reports = mkdtempDisposableSync(join(tmpdir(), 'backend-lines-'))
  const context = await createVitest({
    config: false,
    watch: false,
    coverage: {
      enabled: true,
      provider: 'v8',
      reporter: ['lcovonly'],
      include,
      ...(exclude && { exclude }),
      reportsDirectory: reports.path,
      clean: false,
    },
  })
  try {
    const provider = await context.createCoverageProvider()
    if (!provider) throw new Error('V8 coverage provider unavailable')
    const run = { allTestsRun: true }
    await provider.reportCoverage(await provider.generateCoverage(run), run)
    return read(join(reports.path, 'lcov.info'))
  } finally {
    await context.close()
  }
}

export async function executableLines(include: string[]): Promise<Lines> {
  if (!include.length) return new Map()
  // Vitest takes globs. A changed path like [id].mts must not select i.mts.
  const paths = include.map(path => path.replace(/[\\?*{}()[\]!+@]/g, '\\$&'))
  return withV8Report(paths, file => {
    const { vitestLines } = coverageSources([file])
    // An explicit LF:0 (for example, a re-export barrel) is a usable empty map,
    // just as in a mixed report. Keep Bun evidence if V8 omitted the file entirely.
    const mapped: Lines = new Map()
    for (const path of include) {
      const lines = vitestLines.get(path)
      if (lines) mapped.set(path, lines)
    }
    return mapped
  })
}

export function filterBunCoverage(
  files: string[],
  vitestLines = coverageSources(files).vitestLines,
  fallback: Lines = new Map(),
) {
  const pending = new Set(fallback.keys())
  function filterBun(record: string) {
    if (record.includes('\nBRF:') || !record.includes('\nDA:')) return record
    const source = sourcePath(record)
    if (!source) return record
    const lines = vitestLines.get(source) ?? fallback.get(source)
    if (!lines) return record

    // Bun can omit executable statements. Complete the denominator once per file
    // inside a real Bun record. Later shards can still hit any of those lines.
    const missing = pending.delete(source) ? new Set(lines) : new Set<string>()
    let found = 0
    let hit = 0
    const kept = record.split('\n').filter(entry => {
      if (!entry.startsWith('DA:')) return true
      const line = lineNumber(entry)
      if (!lines.has(line)) return false
      missing.delete(line)
      found++
      if (Number(entry.split(',')[1]) > 0) hit++
      return true
    })
    found += missing.size
    if (missing.size)
      kept.splice(
        kept.indexOf(`SF:${source}`) + 1,
        0,
        ...Array.from(missing, line => `DA:${line},0`),
      )
    return kept
      .map(entry => {
        if (entry.startsWith('LF:')) return `LF:${found}`
        if (entry.startsWith('LH:')) return `LH:${hit}`
        return entry
      })
      .join('\n')
  }

  for (const file of files) {
    const original = records(file)
    const filtered = original.map(filterBun)
    if (filtered.some((record, index) => record !== original[index])) {
      writeFileSync(file, filtered.join('end_of_record'))
    }
  }
}
