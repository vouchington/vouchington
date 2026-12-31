import createError from 'http-errors'
import { checkMessageSafety } from '@services/openai-moderation/message-safety'
import { createOpenAIModeration } from '@services/openai-moderation/request'
import { checkFollowerDistributionSenderRateLimit } from '@services/route-rate-limits/follower-distributions'
import { beginTransaction } from '@data-stores/psql'
import { lockActiveUserSubjectsForMutation } from '@services/user-deletions/active-user-mutation-lock'
import type { PrivateUser } from '@services/users/types'
import sql from 'sql-template-strings'
import {
  assertCanDistribute,
  type CreateDistributionInput,
  validateTarget,
} from './create-guards.mts'
import type { FollowerDistributionAccepted } from './types.mts'
import { parseSendFollowersInput, type SendFollowersInput } from './send-followers-input.mts'

export type FollowerDistributionOptions = SendFollowersInput

/**
 * Preserve target-error precedence when a deferred body is invalid.
 */
export type DeferredFollowerDistributionOptions = () => FollowerDistributionOptions

export function sharePostWithFollowers(
  currentUser: PrivateUser,
  postIdOrSlug: string,
  note?: string,
): Promise<FollowerDistributionAccepted> {
  return createDistribution(currentUser, {
    action: 'post_share',
    postIdOrSlug,
    options: { audience: 'all_followers', note },
  })
}

export function sendPostToFollowers(
  currentUser: PrivateUser,
  postIdOrSlug: string,
  options: FollowerDistributionOptions | DeferredFollowerDistributionOptions,
): Promise<FollowerDistributionAccepted> {
  return createDistribution(currentUser, { action: 'post_send', postIdOrSlug, options })
}

export function shareRssFeedItemWithFollowers(
  currentUser: PrivateUser,
  rssFeedItemId: string,
  note?: string,
): Promise<FollowerDistributionAccepted> {
  return createDistribution(currentUser, {
    action: 'rss_feed_item_share',
    rssFeedItemId,
    options: { audience: 'all_followers', note },
  })
}

export function sendRssFeedItemToFollowers(
  currentUser: PrivateUser,
  rssFeedItemId: string,
  options: FollowerDistributionOptions | DeferredFollowerDistributionOptions,
): Promise<FollowerDistributionAccepted> {
  return createDistribution(currentUser, { action: 'rss_feed_item_send', rssFeedItemId, options })
}

async function createDistribution(
  currentUser: PrivateUser,
  input: CreateDistributionInput,
): Promise<FollowerDistributionAccepted> {
  const senderLimit = await checkFollowerDistributionSenderRateLimit(currentUser.id)
  if (senderLimit.limited) {
    throw createError(429, 'Rate limit exceeded. Please try again later.', {
      retryAfterSeconds: senderLimit.retryAfterSeconds,
    })
  }
  const options = await resolveOptions(currentUser, input)
  if (options.note) {
    await checkMessageSafety(options.note, {
      createTextModeration: async texts => {
        const results = await createOpenAIModeration(texts, undefined, { apiSafetyCheck: true })
        if (results.length !== 1) throw createError(503, 'Could not check your note. Try again.')
        return results
      },
    })
  }
  await using query = await beginTransaction()
  if (options.note) await lockActiveUserSubjectsForMutation(query, [currentUser.id])
  const target = await validateTarget(currentUser, input, query)
  const selectedRecipientIds = await assertCanDistribute(
    currentUser.id,
    input.action,
    target.id,
    options.audience === 'selected_followers' ? options.recipient_user_ids.toSorted() : null,
    query,
  )

  const { rows } = await query(sql`/* createDistribution */
    INSERT INTO follower_distributions (
      sender_user_id,
      action,
      audience,
      note,
      post_id,
      rss_feed_item_id
    )
    VALUES (
      ${currentUser.id},
      ${input.action},
      ${options.audience},
      ${options.note ?? null},
      ${target.kind === 'post' ? target.id : null},
      ${target.kind === 'rss_feed_item' ? target.id : null}
    )
    RETURNING id
  `)
  const distributionId = rows[0]!.id as string
  if (selectedRecipientIds) {
    await query(sql`/* createDistribution:selectedRecipients */
      INSERT INTO follower_distribution_selected_recipients (
        distribution_id,
        recipient_user_id
      )
      SELECT ${distributionId}, selected.recipient_user_id
      FROM unnest(${selectedRecipientIds}::uuid[]) AS selected(recipient_user_id)
      ORDER BY selected.recipient_user_id
    `)
  }

  const result = { status: 'accepted', distribution_id: distributionId }
  await query.commit()
  return result as FollowerDistributionAccepted
}

async function resolveOptions(currentUser: PrivateUser, input: CreateDistributionInput) {
  if (typeof input.options !== 'function') return parseSendFollowersInput(input.options)
  try {
    return parseSendFollowersInput(input.options())
  } catch (error) {
    // A missing target takes precedence over an invalid deferred request.
    await using query = await beginTransaction()
    await validateTarget(currentUser, input, query)
    throw error
  }
}
