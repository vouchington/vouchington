import { onTestFinished } from 'vitest'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { runSplitStep, type SplitStep } from '@data-stores/psql/migration-runner/first-split'
import { firstSplitConfig, firstSplitOptions } from '@queues/psql/enqueues/first-split-config'
import { overrideDynamicConfigFieldsForTest } from './dynamic-config.mts'
import { createOperatorPartitionRaceSchema } from './operator-partition-creation-race.mts'
import { createClassifierRangeRaceTables } from './operator-partition-creation-fixtures.mts'

export async function firstSplitFixture(family: SplitStep['family']) {
  const begin = await createOperatorPartitionRaceSchema()
  const old = getMinUuidv7ForDate(new Date())
  await using setup = await begin()
  if (family === 'classifier') await createClassifierRangeRaceTables(setup, old)
  else {
    await setup.client.query(`
 CREATE TABLE user_data_requests(id uuid PRIMARY KEY) PARTITION BY RANGE(id);
 CREATE TABLE user_data_requests__default PARTITION OF user_data_requests DEFAULT;
 CREATE TABLE user_data_request_attempts(request_id uuid PRIMARY KEY REFERENCES user_data_requests(id)) PARTITION BY RANGE(request_id);
 CREATE TABLE user_data_request_attempts__default PARTITION OF user_data_request_attempts DEFAULT`)
    await setup('/* splitTest:request */ INSERT INTO user_data_requests VALUES ($1)', [old])
  }
  await setup.commit()
  onTestFinished(
    overrideDynamicConfigFieldsForTest(firstSplitConfig, {
      partitionFirstSplitMarginMs: 3600000,
      partitionFirstSplitSafetyMs: 60000,
      partitionFirstSplitValidateTimeoutMs: 1000,
    }),
  )
  const options = await firstSplitOptions()
  const start: SplitStep = { family, stage: 'start' }
  const run = (step: SplitStep) => runSplitStep(step, options, begin)
  const initial = await run(start)
  const bound = initial.deadline! + 60000
  const table =
    family === 'classifier' ? 'classifier_decision_batch_candidates' : 'user_data_requests'
  async function insert(time: number) {
    await using query = await begin()
    const { rows } = await query<{ child: string }>(
      `/* splitTest:insert */ INSERT INTO ${table} VALUES ($1) RETURNING tableoid::regclass::text AS child`,
      [getMinUuidv7ForDate(new Date(time))],
    )
    await query.commit()
    return rows[0]?.child
  }
  async function readOriginal() {
    await using query = await begin()
    const key = family === 'classifier' ? 'batch_id' : 'id'
    const { rows } = await query(
      `/* splitTest:old */ SELECT tableoid::regclass::text AS child FROM ${table} WHERE ${key}=$1`,
      [old],
    )
    return rows
  }
  return { readOriginal, begin, run, initial, bound, insert, table, start, options }
}
