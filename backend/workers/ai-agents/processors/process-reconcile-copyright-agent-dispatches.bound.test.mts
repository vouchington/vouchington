import { getPendingCopyrightAgentDispatches } from '@services/copyright-notices'
import { copyrightSweepConfig } from '@services/copyright-notices/work-limits'
import {
  continuationsAfter,
  failedEmail,
  jobFor,
  jobIds,
  pendingEmail,
  removeTrackedJob,
} from '@voucha/test-helpers/copyright-dispatch-reconcile-fixtures'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { encodeUuidCursorBefore } from '@voucha/test-helpers/modules/pagination/uuid-cursors'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { describe, expect, it, onTestFinished } from 'vitest'
import { copyrightAgentDispatchProcessors } from './process-reconcile-copyright-agent-dispatches.mts'

describe('scheduled copyright email dispatch', () => {
  useCopyrightIntakeEnvironment()

  it.each(['failed', 'succeeded'])('continues past a %s email parse', async status => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(copyrightSweepConfig, {
        agent_email_inspected_row_cap: 1,
        agent_email_max_batches_per_run: 1,
      }),
    )
    const intakeId = status === 'succeeded' ? await pendingEmail() : await failedEmail()
    const emailJobId = jobIds.email(intakeId)
    const jobIdsToRemove = [emailJobId]
    onTestFinished(async () => {
      await Promise.all(jobIdsToRemove.map(removeTrackedJob))
    })
    const after = encodeUuidCursorBefore(intakeId)
    const { page_info: pageInfo } = await getPendingCopyrightAgentDispatches({
      kind: 'email',
      after,
    })
    const end = pageInfo.end_cursor!

    await expect(copyrightAgentDispatchProcessors.email({ after })).resolves.toEqual({
      hasMore: true,
    })

    const continuations = await continuationsAfter('email', end)
    jobIdsToRemove.push(...continuations.map(job => job.id))
    expect(continuations.map(job => job.data)).toEqual([{ after: end }])
    await expect(jobFor(emailJobId)).resolves.toEqual(
      status === 'succeeded'
        ? { name: 'copyright-email-intake', data: { intake_id: intakeId } }
        : null,
    )
  })
})
