import { gracefulShutdown } from '@data-stores/graceful-shutdown'
import { getCompletedScenarioIds, getResults } from './run-support.mts'
import { repeatedResults } from './capture-results.mts'
import { assertPlanRegistry } from './plan-expectations.mts'
import { assertScenarioManifest } from './scenario-manifest-check.mts'
import { assertNoScenarioFailures } from './scenario-failures.mts'
import { runNotificationVisibilityScenarios } from './run-scenarios/notification-visibility.mts'
import { runPublicationScopePageScenarios } from './run-scenarios/publication-scope-pages.mts'
import { NOTIFICATION_VISIBILITY_SCENARIO_IDS } from './notification-visibility-scenario-ids.mts'
import { PUBLICATION_SCOPE_SCENARIO_IDS } from './publication-scope-scenario-ids.mts'
import { isLocalPostgresUrl } from '../local-database-url.mts'

const fixtures = {
  'notification-visibility': [
    runNotificationVisibilityScenarios,
    NOTIFICATION_VISIBILITY_SCENARIO_IDS,
  ],
  'publication-scope': [runPublicationScopePageScenarios, PUBLICATION_SCOPE_SCENARIO_IDS],
} as const

export type PublicationFixture = keyof typeof fixtures

async function main() {
  const fixture = Object.entries(fixtures).find(([name]) => name === process.argv[2])?.[1]
  if (!fixture || !process.send || !process.env.DATABASE_URL)
    throw new Error('Expected an isolated publication fixture')
  const url = new URL(process.env.DATABASE_URL)
  if (!isLocalPostgresUrl(url) || !/^\/voucha_tmp_6909_[a-f0-9]{32}$/.test(url.pathname)) {
    throw new Error('Refusing to run publication fixtures outside their disposable database')
  }
  const [run, expected] = fixture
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
