import assert from 'node:assert/strict'
import { read } from '@data-stores/psql'
import { extractQueryName, getCapturedQueries } from '@voucha/test-helpers/explain-analyze'
import { results, repeatedResults } from '../capture-results.mts'
import { assertRequiredPlanShape } from '../plan-gates.mts'
import { runAndCapture } from '../run-support.mts'

// The full searches share the annotations. Check PostgreSQL's actual result columns
// independently of the service's mapping to IDs. Replay only the captured read.
export async function captureProjection(
  scenario: string,
  name: string,
  columns: string[],
  run: () => Promise<void>,
  fragments: string[] = [],
) {
  await runAndCapture(scenario, run, undefined, name, {
    async afterCapture() {
      const captured = getCapturedQueries().filter(query => extractQueryName(query.text) === name)
      assert.equal(captured.length, 1)
      const query = captured[0]!
      for (const fragment of fragments) assert.ok(query.text.includes(fragment), fragment)
      const { fields } = await read(query.text, query.values)
      assert.deepEqual(
        fields.map(field => field.name),
        columns,
      )
    },
  })
  // The harness normally reports shape failures as advisories. Enforce these bounds on both passes.
  for (const pass of [results, repeatedResults]) {
    for (const result of pass) {
      if (result.scenario_id === scenario) assertRequiredPlanShape(result)
    }
  }
}
