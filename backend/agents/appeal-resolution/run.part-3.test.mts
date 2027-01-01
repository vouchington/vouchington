import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  insertTestPost,
  insertTestUserWarning,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import {
  approveModerationAppeal,
  createModerationAppeal,
  updateModerationAppealDraft,
} from '@services/moderation-appeals'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import type { PrivateUser } from '@services/users/types'
import { runAppealResolutionAgent } from './run.mts'
import { appealResolutionRunInputForTest } from '@voucha/test-helpers/appeal-resolution-run'
import { TEST_MODEL_SELECTION } from '@voucha/test-helpers/agents/model-call-result'
import type { AgentModelCaller } from '@agents/_shared'

describe('runAppealResolutionAgent terminal lifecycle', () => {
  let staff: PrivateUser
  let appellant: PrivateUser

  beforeAll(async () => {
    staff = await createTestUser()
    appellant = await createTestUser()
  })

  it('does not bill a model call when a queued manual rerun reaches an approved appeal', async () => {
    const warning = await insertTestUserWarning({
      userId: appellant.id,
      issuedById: staff.id,
      reason: `Terminal appeal warning ${randomUUID()}`,
    })
    const { appeal } = await createModerationAppeal(
      appellant,
      WEB_PROVENANCE,
      parseCreateModerationAppealInput({
        target_type: 'warning',
        target_id: warning.id,
        appeal_reason: `Terminal appeal reason ${randomUUID()}`,
      }),
    )
    await updateModerationAppealDraft(staff.id, appeal.id, {
      publicResponse: 'Approved human response.',
    })
    const runInput = await appealResolutionRunInputForTest(appeal.id, staff.id)
    await approveModerationAppeal(staff.id, appeal.id, 'Approved human response.')
    const callModel = vi.fn<AgentModelCaller<never>>()

    await runAppealResolutionAgent(runInput, TEST_MODEL_SELECTION, callModel)

    expect(callModel).not.toHaveBeenCalled()
  })

  it('keeps the appellant for server work on an anonymous post appeal', async () => {
    const postId = await insertTestPost({
      title: 'Removed post',
      slug: `anonymous-agent-appeal-${randomUUID()}`,
      createdById: appellant.id,
      markdown: 'Removed content',
      clearanceStatus: 'rejected',
      isAnonymous: true,
    })
    const { appeal } = await createModerationAppeal(
      appellant,
      WEB_PROVENANCE,
      parseCreateModerationAppealInput({
        target_type: 'removal',
        target_id: postId,
        appeal_reason: 'Please review',
      }),
    )
    const runInput = await appealResolutionRunInputForTest(appeal.id, staff.id)
    const callModel = vi.fn<AgentModelCaller<never>>().mockRejectedValue(new Error('stop'))

    await expect(
      runAppealResolutionAgent(runInput, TEST_MODEL_SELECTION, callModel),
    ).rejects.toThrow('stop')

    expect(callModel.mock.calls[0]![1]).toBe(appellant.id)
  })
})
