import createHttpError from 'http-errors'
import { isUUID } from '@modules/utils'
import { createReportInputParser, ReportValidationError } from '@vouchington/utils/moderation'
import {
  MODERATION_REPORT_ENTITY_TYPES,
  MODERATION_REPORT_REASONS,
  type ModerationReportEntityType,
  type ModerationReportReason,
} from './config.mts'

export interface CreateModerationReportInput {
  entityType: ModerationReportEntityType
  entityId: string
  reason: ModerationReportReason
  note: string | null
  /** The notification or feed entry whose sender note is reported. Only for user reports. */
  deliveryId?: string
  vouchNoteId?: string
}

const reportInputParser = createReportInputParser<
  ModerationReportEntityType,
  string,
  ModerationReportReason
>({
  targetTypes: MODERATION_REPORT_ENTITY_TYPES,
  reasons: MODERATION_REPORT_REASONS,
  parseTargetId(value) {
    return isUUID(value) ? value : null
  },
  maxNoteLength: 1000,
})

export function parseCreateModerationReportInput(raw: {
  entityType?: unknown
  entityId?: unknown
  reason?: unknown
  note?: unknown
  deliveryId?: unknown
  vouchNoteId?: unknown
}): CreateModerationReportInput {
  try {
    // The existing API reports this product-policy error before validating the optional note.
    // Keep that precedence while the generic parser owns the remaining validation sequence.
    if (
      typeof raw.entityType === 'string' &&
      (MODERATION_REPORT_ENTITY_TYPES as readonly string[]).includes(raw.entityType) &&
      typeof raw.entityId === 'string' &&
      isUUID(raw.entityId) &&
      (raw.reason === 'vote_manipulation' || raw.reason === 'proof') &&
      raw.entityType !== 'post'
    ) {
      throw new ReportValidationError(
        'invalid_reason',
        `${raw.reason} reason is only valid for posts`,
      )
    }

    const draft = reportInputParser.parse({
      targetType: raw.entityType,
      targetId: raw.entityId,
      reason: raw.reason,
      note: raw.note,
    })

    const input = {
      entityType: draft.target.type,
      entityId: draft.target.id,
      reason: draft.reason,
      note: draft.note,
    }
    if (raw.vouchNoteId !== undefined) {
      if (
        raw.deliveryId != null ||
        input.entityType !== 'user' ||
        typeof raw.vouchNoteId !== 'string' ||
        !isUUID(raw.vouchNoteId)
      )
        throw createHttpError(422, 'Invalid vouch note ID')
      return { ...input, vouchNoteId: raw.vouchNoteId }
    }
    if (raw.deliveryId === undefined || raw.deliveryId === null) return input
    if (
      input.entityType !== 'user' ||
      typeof raw.deliveryId !== 'string' ||
      !isUUID(raw.deliveryId)
    )
      throw createHttpError(422, 'Invalid delivery ID')
    return { ...input, deliveryId: raw.deliveryId }
  } catch (err) {
    if (err instanceof ReportValidationError) {
      throw createHttpError(422, reportValidationMessage(err))
    }
    throw err
  }
}

const reportValidationMessages: Record<ReportValidationError['code'], string> = {
  invalid_target_type: 'Invalid entity type',
  invalid_target_identifier: 'Invalid entity ID',
  invalid_reason: 'Invalid reason',
  invalid_note: 'Invalid note',
  note_too_long: 'Note must be 1000 characters or fewer',
}

function reportValidationMessage(error: ReportValidationError): string {
  if (error.code === 'invalid_reason' && error.message.endsWith('reason is only valid for posts')) {
    return error.message
  }

  return reportValidationMessages[error.code]
}
