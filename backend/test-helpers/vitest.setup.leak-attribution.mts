import { readFileSync, writeSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect } from 'vitest'
import { read } from '@data-stores/psql'

// Names the file that was running while a forbidden kind of row appeared, so a shard-end leak
// failure (ci/backend-leak-check.sql, run by the backend unit step) points at a suspect instead of
// at the victim. Forks run files in parallel on one database, so a row another fork has in flight
// also shows as growth: the lines are suspects, and only the shard-end check fails the build.
// One query per snapshot, two per file; off outside CI.
const enabled = process.env.BACKEND_LEAK_ATTRIBUTION === '1'
const leakCheckSql = enabled
  ? readFileSync(fileURLToPath(new URL('../../ci/backend-leak-check.sql', import.meta.url)), 'utf8')
  : ''

type Counts = Record<string, number>

async function snapshot(): Promise<Counts> {
  // Read the same SQL file as the shard-end gate so both count exactly the same forbidden rows.
  const { rows } = await read<{ kind: string; count: number }>(leakCheckSql)
  return Object.fromEntries(rows.map(row => [row.kind, row.count]))
}

function report(line: string): void {
  try {
    writeSync(2, `${line}\n`)
  } catch {
    // Attribution is a diagnostic; it must not replace the test result.
  }
}

export function startSharedLeakAttribution(file?: string) {
  if (!enabled) return
  let before: Counts | undefined

  beforeAll(async () => {
    try {
      before = await snapshot()
    } catch (err) {
      before = undefined
      report(`[backend-leak-suspect] snapshot failed: ${String(err)}`)
    }
  })

  afterAll(async () => {
    if (!before) return
    try {
      const after = await snapshot()
      const grown: string[] = []
      for (const [kind, count] of Object.entries(after)) {
        const was = before[kind] ?? 0
        if (count > was) grown.push(`${kind}=${was}->${count}`)
      }
      if (grown.length > 0)
        report(
          `[backend-leak-suspect] ${file ?? expect.getState().testPath ?? 'unknown file'} ${grown.join(' ')}`,
        )
    } catch (err) {
      report(`[backend-leak-suspect] snapshot failed: ${String(err)}`)
    }
  })
}

if (process.env.BUN_TEST_SHARED_STORES !== '1') startSharedLeakAttribution()
