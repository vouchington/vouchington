import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

// A scenario that stalls to the statement timeout leaves one 57014 and no cause (#7415). The seeds
// a scenario ran, with how long each took and how big their tables were, tell a slow seed from a
// slow capture. The timings stay in memory and print only when the scenario fails.
interface SeedTiming {
  label: string
  ms: number
  failed: boolean
  relations: readonly string[]
}

let timings: SeedTiming[] = []

export function resetSeedDiagnostics(): void {
  timings = []
}

/** Runs one seed statement and records how long it took, whether or not it throws. */
export async function timeSeed<Result>(
  label: string,
  relations: readonly string[],
  seed: () => Promise<Result>,
): Promise<Result> {
  const startedAt = performance.now()
  let failed = true
  try {
    const result = await seed()
    failed = false
    return result
  } finally {
    timings.push({ label, ms: performance.now() - startedAt, failed, relations })
  }
}

/** Prints the seed timings and the planner's size estimates for their relations. Never throws. */
export async function reportSeedDiagnostics(scenario: string): Promise<void> {
  if (timings.length === 0) return
  const prefix = `[explain-seed-diagnostics] ${scenario}`
  for (const timing of timings)
    console.error(
      `${prefix} seed ${timing.label} ${timing.failed ? 'failed after' : 'took'} ${timing.ms.toFixed(0)}ms`,
    )
  try {
    const relations = [...new Set(timings.flatMap(timing => timing.relations))]
    const { rows } = await read<{ relation: string; relpages: number; reltuples: number }>(sql`
      /* explainSeedRelationSizes */
      SELECT relation::regclass::text AS relation, c.relpages, c.reltuples::bigint AS reltuples
      FROM unnest(${relations}::regclass[]) AS relation
      JOIN pg_class c ON c.oid = relation`)
    for (const row of rows)
      console.error(`${prefix} ${row.relation} relpages=${row.relpages} reltuples=${row.reltuples}`)
  } catch (err) {
    console.error(`${prefix} relation sizes unavailable: ${String(err)}`)
  }
}
