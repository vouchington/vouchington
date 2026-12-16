import { psql } from '@queues/psql/queues'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { withScopedPartitionOperator } from '@voucha/test-helpers/operator-partition-creation-race'
import processPsql from '../processors.mts'
import { describe, expect, it } from 'vitest'
import { advanceSplit, runSplitStep } from '@data-stores/psql/migration-runner/first-split'
import { readPartitionSizes } from '@data-stores/psql/partition-sizes'
import { firstSplitFixture } from '@voucha/test-helpers/first-split'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { backendResponseContracts } from '@voucha/test-helpers/api-fixtures/response-contracts'
import { validateResponseContract } from '@voucha/test-helpers/api-fixtures/contract-schema'
describe.each(['classifier', 'user-data-request'] as const)('%s first split', family => {
  it('resumes through the worker with a deadline timer and a single validation job', async () => {
    const { begin, start, initial } = await firstSplitFixture(family)
    const previous = new Set((await readAllQueueJobs(psql)).map(job => job.id))
    const deadline = { family, stage: 'deadline' } as const
    await withScopedPartitionOperator(begin, () =>
      processPsql('createPartitions', { firstSplit: start }),
    )
    const added = (await readAllQueueJobs(psql)).filter(
      job => !previous.has(job.id) && job.name === 'createPartitions',
    )
    expect(added.map(job => job.data)).toEqual(
      expect.arrayContaining([
        { firstSplit: deadline, firstSplitWake: true },
        { firstSplit: initial.next },
      ]),
    )
    expect(added).toHaveLength(2)
    const timer = added.find(job => job.opts.delay)
    expect(timer?.opts.delay).toBeGreaterThan(0)
    await processPsql('createPartitions', { firstSplit: deadline, firstSplitWake: true })
    const jobs = (await readAllQueueJobs(psql)).filter(
      job => !previous.has(job.id) && job.name === 'createPartitions',
    )
    expect(jobs.map(job => job.data)).toContainEqual({ firstSplit: deadline })
    await Promise.all(jobs.map(job => job.remove()))
  })
  it('resumes every committed stage and keeps earlier and later keys in DEFAULT', async () => {
    const { run, initial, bound, insert, table, start, readOriginal } =
      await firstSplitFixture(family)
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
    expect(await readOriginal()).toEqual([{ child: `${table}__default` }])
  })
  it('drops stalled checks at the deadline and discards stale validation jobs', async () => {
    const { begin, initial, bound, insert, table, options, run, start } =
      await firstSplitFixture(family)
    await using query = await begin()
    const due = await advanceSplit(query, { family, stage: 'deadline' }, options, initial.deadline!)
    expect(due.next?.stage).toBe('release')
    await query.commit()
    await using release = await begin()
    expect(await advanceSplit(release, due.next!, options, initial.deadline!)).toEqual({
      next: start,
    })
    await release.commit()
    expect(await run(due.next!)).toEqual({ next: start })
    expect(await insert(bound)).toBe(`${table}__default`)
    expect(await run(initial.next!)).toEqual({})
    expect((await run(start)).deadline).toBeGreaterThan(initial.deadline!)
  })
  it('releases the write restriction without automatic restart on a deadline timeout', async () => {
    const { begin, initial, options, insert, bound, table } = await firstSplitFixture(family)
    await using record = await begin()
    const result = await advanceSplit(
      record,
      { ...initial.next!, stage: 'timeout' },
      options,
      initial.deadline!,
    )
    expect(result).toEqual({ refusal: 'validate_timeout', deadline: initial.deadline })
    await record.commit()
    expect(await insert(bound)).toBe(`${table}__default`)
    await using sweep = await begin()
    expect(
      await advanceSplit(sweep, { family, stage: 'deadline' }, options, initial.deadline!),
    ).toEqual({})
    await sweep.commit()
  })
  it.each(['55P03', '40001'])('defers %s without losing the validation cursor', async code => {
    const { begin, initial, options, run } = await firstSplitFixture(family)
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
    const { begin, initial, options, run, start } = await firstSplitFixture(family)
    const error = Object.assign(new Error('statement timeout'), { code: '57014' })
    const result = await runSplitStep(initial.next!, options, async budget =>
      rejectQuery(await begin(budget), sql => sql.includes('firstSplit:validate'), error),
    )
    expect(result).toMatchObject({ refusal: 'validate_timeout' })
    expect(result.next).toBeUndefined()
    expect(await run(start)).toEqual(result)
    await using query = await begin()
    const tables = (await readPartitionSizes(query, family)).map(({ children, ...table }) => ({
      ...table,
      partitions: children,
      partition_count: children.length,
      total_size_bytes: 0,
    }))
    expect(
      validateResponseContract(backendResponseContracts['GET:/api/v1/psql/partitions']!.schema, {
        tables,
      }),
    ).toEqual([])
    expect(tables.map(row => row.split_refusal)).toEqual(
      Array(family === 'classifier' ? 4 : 2).fill('validate_timeout'),
    )
  })
})
