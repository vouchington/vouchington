import { beginTransaction, write } from '@data-stores/psql'
import { pruneExpiredTopicImportAttempts } from '@services/user-import-export/topic-import-attempts'
import { withRolledBackCapture } from './rollback-capture.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { results, repeatedResults } from '../capture-results.mts'
import { assertRequiredPlanShape } from '../plan-gates.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { resolveSeedAnchor, SEED_ANCHOR_DATE_ENV } from '../seed-data/seed-anchor.mts'

const EXPLAIN_TOPIC_IMPORT_ATTEMPT_KEY = '019e0000-1800-7000-8000-000000000000'

async function captureRetention(): Promise<void> {
  const now = new Date(resolveSeedAnchor(process.env[SEED_ANCHOR_DATE_ENV]).dayAnchorMs)
  const lowerBoundDate = new Date(now.getTime() - 2 * 60 * 60 * 1000)
  registerScenarioContract('topic-import-attempts-retention', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_user_topic_import_attempts__retention'] },
      { kind: 'custom', name: 'topicImportAttempts' },
    ],
  })
  await using transaction = await beginTransaction()
  await runAndCapture(
    'topic-import-attempts-retention',
    () =>
      withRolledBackCapture(transaction, () =>
        pruneExpiredTopicImportAttempts(now, 100, lowerBoundDate, { query: transaction }),
      ),
    undefined,
    'pruneExpiredTopicImportAttempts',
    { transaction },
  )
  // The shared harness reports shape failures as advisories. A scan here must fail the scenario.
  for (const pass of [results, repeatedResults]) {
    for (const result of pass) {
      if (result.scenario_id === 'topic-import-attempts-retention') assertRequiredPlanShape(result)
    }
  }
}

export async function runTopicImportAttemptScenarios(): Promise<void> {
  await captureRetention()
  registerScenarioContract('topic-import-attempts-user-key', {
    expectations: [
      { kind: 'usesIndexes', indexes: ['user_topic_import_attempts_user_key_unique'] },
      { kind: 'custom', name: 'topicImportAttempts' },
    ],
  })
  await runAndCapture('topic-import-attempts-user-key', () =>
    write(
      `/* claimTopicImportAttempt.get */
        SELECT id, intent_sha256, response, retention_expires_at <= clock_timestamp() AS expired
        FROM user_topic_import_attempts
        WHERE user_id = $1 AND idempotency_key = $2
        FOR UPDATE`,
      [seedUser.id, EXPLAIN_TOPIC_IMPORT_ATTEMPT_KEY],
    ),
  )
}
