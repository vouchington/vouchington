import { describe, expect, it, onTestFinished } from 'vitest'
import { getMinUuidv7ForDate } from '../../../modules/utils/ids.mts'
import {
  advanceSplit,
  runSplitStep,
  type Family,
  type SplitStep,
} from '@data-stores/psql/migration-runner/first-split'
import { readPartitionSizes } from '@data-stores/psql/partition-sizes'
import { firstSplitConfig, firstSplitOptions } from '@queues/psql/enqueues/first-split-config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createOperatorPartitionRaceSchema } from '@voucha/test-helpers/operator-partition-creation-race'
import { createClassifierRangeRaceTables } from '@voucha/test-helpers/operator-partition-creation-fixtures'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'

async function fixture(family: Family) {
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
  return { old, begin, run, initial, bound, insert, table, start, options }
}

describe.each(['classifier', 'user-data-request'] as const)('%s first split', family => {
  it('resumes every committed stage and keeps earlier and later keys in DEFAULT', async () => {
    const { begin, run, initial, bound, insert, table, start, old } = await fixture(family)
    expect((await run(start)).next).toEqual(initial.next)
    let step = initial.next!
    for (let i = 0; i < (family === 'classifier' ? 4 : 2); i++) {
      expect(step.stage).toBe('validate')
      const result = await run(step)
      expect((await run(step)).next).toEqual(result.next)
      step = result.next!
    }
    expect(step.stage).toBe('attach')
    expect(await run(step)).toEqual({})
    expect(await run(step)).toEqual({})
    expect(await run(start)).toEqual({})
    expect(await insert(bound)).toContain(`${table}__r_`)
    expect(await insert(bound + 367 * 86400000)).toBe(`${table}__default`)
    await using query = await begin()
    const key = family === 'classifier' ? 'batch_id' : 'id'
    const { rows } = await query(
      `/* splitTest:old */ SELECT tableoid::regclass::text AS child FROM ${table} WHERE ${key}=$1`,
      [old],
    )
    expect(rows).toEqual([{ child: `${table}__default` }])
  })
  it('drops stalled checks at the deadline and discards stale validation jobs', async () => {
    const { begin, initial, bound, insert, table, options, run, start } = await fixture(family)
    await using query = await begin()
    expect(
      await advanceSplit(query, { family, stage: 'deadline' }, options, initial.deadline!),
    ).toEqual({ next: start })
    await query.commit()
    expect(await insert(bound)).toBe(`${table}__default`)
    expect(await run(initial.next!)).toEqual({})
    expect((await run(start)).deadline).toBeGreaterThan(initial.deadline!)
  })
  it.each(['55P03', '40001'])('defers %s without losing the validation cursor', async code => {
    const { begin, initial, options, run } = await fixture(family)
    const step = initial.next!
    const result = await runSplitStep(step, options, async budget =>
      rejectQuery(
        await begin(budget),
        sql => sql.includes('firstSplit:validate'),
        Object.assign(new Error('transient conflict'), { code }),
      ),
    )
    expect(result).toEqual({ next: step, defer: true })
    expect((await run(step)).next?.index).toBe(1)
  })
  it('records validation timeout without retrying the scan', async () => {
    const { begin, initial, options, run, start } = await fixture(family)
    const error = Object.assign(new Error('statement timeout'), { code: '57014' })
    const result = await runSplitStep(initial.next!, options, async budget =>
      rejectQuery(await begin(budget), sql => sql.includes('firstSplit:validate'), error),
    )
    expect(result).toMatchObject({ refusal: 'validate_timeout' })
    expect(result.next).toBeUndefined()
    expect(await run(start)).toEqual(result)
    await using query = await begin()
    expect((await readPartitionSizes(query, family)).map(row => row.split_refusal)).toEqual(
      Array(family === 'classifier' ? 4 : 2).fill('validate_timeout'),
    )
  })
})
