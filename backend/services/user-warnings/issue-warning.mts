import assert from 'http-assert'
import {
  isModerationReportInCommunityScope,
  resolveModerationReport,
} from '@services/moderation-reports'
import type { ModerationTrainingEvidence } from '@services/moderation-training'
import { createUserWarning } from './create.mts'
import { maskIssuedUserWarning } from './mask.mts'
import type { CreateUserWarningRequest } from './parse.mts'
import { resolveWarningTarget } from './target.mts'
import type { PrivateUser } from '@services/users/types'

export async function issueUserWarning(
  staffUser: PrivateUser,
  request: CreateUserWarningRequest,
  trainingEvidence: ModerationTrainingEvidence,
) {
  const input = await resolveWarningTarget(request)
  if (input.reportId && input.communityId)
    assert(
      await isModerationReportInCommunityScope(input.reportId, input.communityId),
      422,
      'Report does not belong to the specified community',
    )
  const warning = await createUserWarning(staffUser.id, input, { returnExistingForReport: true })
  if (input.reportId && input.resolveReport)
    await resolveModerationReport(input.reportId, {
      status: 'actioned',
      resolvedById: staffUser.id,
      communityId: input.communityId ?? undefined,
      trainingEvidence,
    })
  return maskIssuedUserWarning(warning, staffUser)
}
