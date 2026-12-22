import { ruleYamlWithoutExamples } from './ast-grep-rule-yaml.mts'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const baseline = 'static-code-analysis/web-english-baseline.txt'

interface Hit {
  file: string
  text: string
  range: { start: { line: number } }
}

export function scanEnglish(paths: string[]): Hit[] {
  const output = execFileSync(
    'ast-grep',
    [
      'scan',
      '--inline-rules',
      ruleYamlWithoutExamples(readFileSync('ast-grep-rules/web-english.yml', 'utf8')),
      '--warning=web-english',
      '--json=compact',
      ...paths,
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  )
  return JSON.parse(output) as Hit[]
}

function entry(hit: Hit): string {
  return `${hit.file} ${hit.text.trim().replace(/\s+/gu, ' ')}`
}

// Keep one row per occurrence. Moving a line is harmless, duplicating it is not.
export function checkEnglish(hits: Hit[], expected: string): string[] {
  const actual = hits
    .map(entry)
    .toSorted()
    .map(row => `${row}\n`)
    .join('')
  if (actual === expected) return []
  const remaining = expected.split('\n').filter(Boolean)
  const errors: string[] = []
  for (const hit of hits) {
    const index = remaining.indexOf(entry(hit))
    if (index === -1)
      errors.push(`${hit.file}:${hit.range.start.line + 1} Translate ${hit.text.trim()}`)
    else remaining.splice(index, 1)
  }
  for (const stale of remaining) errors.push(`Remove stale row from ${baseline}: ${stale}`)
  if (!errors.length) errors.push(`Keep ${baseline} sorted with one newline per row`)
  return errors
}

if (import.meta.main) {
  const hits = scanEnglish(['web/app', 'web/components', 'web/hooks', 'web/lib'])
  const errors = checkEnglish(hits, readFileSync(baseline, 'utf8'))
  for (const error of errors) console.error(error)
  if (errors.length) process.exitCode = 1
}
