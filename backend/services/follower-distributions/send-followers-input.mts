import { isUUID } from '@modules/utils'
import createError from 'http-errors'
import {
  getFollowerDistributionRecipientsMax,
  getFollowerDistributionNoteMax,
} from '@services/user-product-limits'

// Escaped surrogate pairs take 12 bytes each, plus the JSON object around the note.
export const SHARE_NOTE_BODY_LIMIT = '24kb'

export type SendFollowersInput =
  | { audience: 'all_followers'; note?: string }
  | { audience: 'selected_followers'; recipient_user_ids: string[]; note?: string }

export function parseShareNote(body: unknown): { note?: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createError(400, 'Invalid request body')
  }
  const input = body as Record<string, unknown>
  assertOnlyFields(input, ['note'])
  if (input.note === undefined) return {}
  const limit = getFollowerDistributionNoteMax()
  // Surrounding whitespace is never stored, so it does not count against the limit either.
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (Array.from(note).length > limit)
    throw createError(400, `Enter a note between 1 and ${limit} characters.`, {
      code: 'NOTE_TOO_LONG',
    })
  if (!note || note.includes('\0')) {
    throw createError(400, `Enter a note between 1 and ${limit} characters.`)
  }
  return { note }
}

export function parseSendFollowersInput(body: unknown): SendFollowersInput {
  if (!body || typeof body !== 'object') {
    throw createError(400, 'Invalid request body')
  }

  const input = body as Record<string, unknown>

  if (input.audience !== 'all_followers' && input.audience !== 'selected_followers') {
    throw createError(400, 'Invalid audience')
  }

  if (input.audience === 'selected_followers') {
    assertOnlyFields(input, ['audience', 'recipient_user_ids', 'note'])

    if (!Array.isArray(input.recipient_user_ids)) {
      throw createError(400, 'recipient_user_ids is required for selected_followers')
    }

    if (input.recipient_user_ids.length === 0) {
      throw createError(400, 'recipient_user_ids must include at least one follower')
    }

    const maxRecipients = getFollowerDistributionRecipientsMax()
    if (input.recipient_user_ids.length > maxRecipients) {
      throw createError(400, `recipient_user_ids can include at most ${maxRecipients} followers`)
    }

    const recipientUserIds = input.recipient_user_ids.filter(
      (id): id is string => typeof id === 'string' && isUUID(id),
    )

    if (recipientUserIds.length !== input.recipient_user_ids.length) {
      throw createError(400, 'recipient_user_ids must contain valid UUIDs')
    }

    if (new Set(recipientUserIds).size !== recipientUserIds.length) {
      throw createError(400, 'recipient_user_ids must not contain duplicates')
    }

    return {
      audience: input.audience,
      recipient_user_ids: recipientUserIds,
      ...parseShareNote({ note: input.note }),
    }
  }

  assertOnlyFields(input, ['audience', 'note'])
  return { audience: input.audience, ...parseShareNote({ note: input.note }) }
}

function assertOnlyFields(input: Record<string, unknown>, allowedFields: string[]): void {
  if (Object.keys(input).some(field => !allowedFields.includes(field))) {
    throw createError(400, 'Unexpected request fields')
  }
}
