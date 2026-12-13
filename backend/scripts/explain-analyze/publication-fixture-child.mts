import { gracefulShutdown } from '@data-stores/graceful-shutdown'
import { getCompletedScenarioIds, getResults } from './run-support.mts'
import { repeatedResults } from './capture-results.mts'
import { assertPlanRegistry } from './plan-expectations.mts'
import { assertScenarioManifest } from './scenario-manifest-check.mts'
import { assertNoScenarioFailures } from './scenario-failures.mts'
import { isLocalPostgresUrl } from '../local-database-url.mts'
import { assertSeedAnchorMatches } from './seed-anchor-check.mts'
import { isolatedFixtures } from './isolated-fixtures.mts'

async function main() {
  const fixture = isolatedFixtures.find(({ name }) => name === process.argv[2])
  if (!fixture || !process.send || !process.env.DATABASE_URL)
    throw new Error('Expected an isolated EXPLAIN fixture')
  const url = new URL(process.env.DATABASE_URL)
  if (!isLocalPostgresUrl(url) || !/^\/voucha_tmp_6909_[a-f0-9]{32}$/.test(url.pathname)) {
    throw new Error('Refusing to run EXPLAIN fixtures outside their disposable database')
  }
  const { run, expected } = fixture
  await assertSeedAnchorMatches()
  await run()
  assertNoScenarioFailures()
  const completedScenarioIds = getCompletedScenarioIds()
  const results = getResults()
  assertScenarioManifest(completedScenarioIds, expected)
  assertPlanRegistry(results.map(result => result.scenario_id ?? ''))
  await new Promise<void>((resolve, reject) => {
    process.send!({ results, repeatedResults, completedScenarioIds }, (err: Error | null) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

await main().finally(async () => {
  process.disconnect?.()
  await gracefulShutdown()
})
