import { describe, expect, it, vi } from 'vitest'
import { listEvalRuns } from '@services/evals'
import { listDueEvalJobs } from '@services/evals/job-store'
import { setup, response } from '@voucha/test-helpers/entities/eval-worker'
import { ageEvalJob } from '../../test-helpers/data-stores/psql/eval-job-expiry.mts'
import { makeEvalDue } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { requestEvalRun, processEvalJob } from './index.mts'

describe('eval receipt reconciliation', () => {
  it('keeps an expired paid receipt through cleanup until its cost can be published', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(id, { ...request, attempts: 5 })
    const submit = vi.fn<() => Promise<string>>(async () => 'paid')
    await processEvalJob(job, { checkCap: async () => null, submit })
    const expired = await ageEvalJob(job)
    await makeEvalDue(expired)
    await listDueEvalJobs(25)
    const pending = vi.fn<() => Promise<null>>(async () => null)
    await processEvalJob(expired, { submit, poll: pending })
    expect(pending).toHaveBeenCalledOnce()
    expect((await listEvalRuns(id, request.evalSetId)).results).toHaveLength(0)
    await makeEvalDue(expired)
    await listDueEvalJobs(25)
    await processEvalJob(expired, {
      submit,
      poll: async (_, batch, items) => {
        expect(batch).toBe('paid')
        return new Map(items.map(item => [item.id, { result: response() }]))
      },
    })
    expect(submit).toHaveBeenCalledOnce()
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(Number(run.agent_cost_microunits)).toBeGreaterThan(0)
    expect(attempts).toHaveLength(2)
    expect(attempts.every(a => a.raw_output === null && a.error_kind === 'cancelled')).toBe(true)
  })
})
