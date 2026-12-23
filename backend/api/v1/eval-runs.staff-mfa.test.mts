import { describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { setupBatch, storyResponse } from '@voucha/test-helpers/entities/eval-worker'
import { removeTestUserRole } from '@voucha/test-helpers/entities/user-role-removal'
import { listEvalRuns } from '@services/evals'
import { checkpointEvalJob, claimEvalJob } from '@services/evals/job-store'
import { processEvalJob, requestEvalRun } from '@services/eval-runner'

/** A global eval set, its administrator, and a pilot run of its one case. */
async function setup() {
  const fixture = await setupBatch()
  const pilot = vi.fn<() => Promise<ReturnType<typeof storyResponse>>>(async () => storyResponse())
  const request = createRequest()
  const start = () =>
    request
      .post(`/api/v1/evals/${fixture.request.evalSetId}/runs`)
      .send({ ...fixture.request, pilotCaseId: fixture.caseId, evalSetId: undefined })
  const run = async (jobId: string) => {
    await processEvalJob(jobId, { pilot, checkCap: async () => null })
    await processEvalJob(jobId, { pilot })
  }
  /** The run history as another administrator reads it, so removing a role hides nothing. */
  const statuses = async () => {
    const reader = await createTestUser({ administrator: true })
    const actor = await loadTestEvalActor(reader.id)
    const { results } = await listEvalRuns(actor, fixture.request.evalSetId)
    return results.map(result => result.status)
  }
  return { ...fixture, http: request, start, run, pilot, statuses }
}

describe('queued eval runs and the administrator second factor', () => {
  it('admits nothing on a session with no second factor', async () => {
    const { admin, http, start } = await setup()
    await http.authenticateAsRaw(admin)

    await start().expect(404)
  })

  it('runs a job admitted on a session with a verified second factor', async () => {
    const { admin, http, start, run, pilot, statuses } = await setup()
    await http.authenticateAsMfa(admin)
    const { body } = await start().expect(200)

    await run(body.id as string)

    expect(pilot).toHaveBeenCalledOnce()
    await expect(statuses()).resolves.toEqual(['completed'])
  })

  it('refuses the job when the role is removed before it runs', async () => {
    const { admin, http, start, run, pilot, statuses } = await setup()
    await http.authenticateAsMfa(admin)
    const { body } = await start().expect(200)
    await removeTestUserRole(admin.id, 'administrator')

    await run(body.id as string)

    expect(pilot).not.toHaveBeenCalled()
    await expect(statuses()).resolves.toEqual(['cancelled'])
  })

  it('does not take the stored role for a job whose admission did not use it', async () => {
    const { id, caseId, request, run, pilot, statuses } = await setup()
    const jobId = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    const job = (await claimEvalJob(jobId))!
    await checkpointEvalJob(
      { ...job, progress: { ...job.progress, administratorAdmitted: false } },
      0,
    )

    await run(jobId)

    expect(pilot).not.toHaveBeenCalled()
    await expect(statuses()).resolves.toEqual(['cancelled'])
  })
})
