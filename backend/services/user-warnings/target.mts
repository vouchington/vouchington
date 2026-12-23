import assert from 'http-assert'
import { getModerationReportTargetUserId } from '@services/moderation-reports'
import type { CreateUserWarningInput, CreateUserWarningRequest } from './parse.mts'

/** A report's warning target comes from the report, never from the caller. */
export async function resolveWarningTarget(
  request: CreateUserWarningRequest,
): Promise<CreateUserWarningInput> {
  if (request.reportId === null) return request
  const userId = await getModerationReportTargetUserId(request.reportId)
  assert(userId !== null, 404, 'Report not found')
  return { ...request, userId }
}
