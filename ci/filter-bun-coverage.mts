import { readFileSync, writeFileSync } from 'node:fs'

export function filterBunCoverage(files: string[]) {
  const vitestLines = new Map<string, Set<string>>()

  function records(file: string) {
    return readFileSync(file, 'utf8').split('end_of_record')
  }

  function lineNumber(entry: string) {
    return entry.slice(3, entry.indexOf(','))
  }

  // A report can contain both producers. Only Vitest writes branch totals, even at zero.
  for (const file of files) {
    for (const record of records(file)) {
      if (!record.includes('\nBRF:')) continue
      const entries = record.split('\n')
      const source = entries.find(entry => entry.startsWith('SF:'))
      if (!source) continue
      const lines = vitestLines.get(source) ?? new Set<string>()
      for (const entry of entries) {
        if (entry.startsWith('DA:')) lines.add(lineNumber(entry))
      }
      vitestLines.set(source, lines)
    }
  }

  function filterBun(record: string) {
    if (record.includes('\nBRF:')) return record
    const entries = record.split('\n')
    const source = entries.find(entry => entry.startsWith('SF:'))
    const lines = source && vitestLines.get(source)
    if (!lines) return record

    let found = 0
    let hit = 0
    const kept = entries.filter(entry => {
      if (!entry.startsWith('DA:')) return true
      if (!lines.has(lineNumber(entry))) return false
      found++
      if (Number(entry.split(',')[1]) > 0) hit++
      return true
    })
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
