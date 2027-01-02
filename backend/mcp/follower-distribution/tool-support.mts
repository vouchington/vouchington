import {
  markFollowerDistributionFailed,
  type FollowerDistributionAccepted,
} from '@services/follower-distributions'
import {
  FOLLOWER_DISTRIBUTION_NOTE_MAX,
  FOLLOWER_DISTRIBUTION_RECIPIENTS_MAX,
} from '@services/user-product-limits'
import { enqueueProcessFollowerDistribution } from '@queues/follower-distributions/enqueues'
import { objectSchema, successSchema } from '@vouchington/mcp-server/schema'
import { userReferenceSchema } from '../entity-reference-schema.mts'
import { deleteShare } from '@services/follower-distributions/delete'
import { requireActiveToolUser } from '../private-user.mts'
import { getDelegatedToolAuthority } from '../delegated-authority.mts'
import type { MergedToolSource } from '../create-merged-tool.mts'

const UUID_SCHEMA = { type: 'string', format: 'uuid' }

export function deleteShareSource(
  target: 'post_share' | 'rss_feed_item_share',
): MergedToolSource<{ distribution_id: string }, { success: true }> {
  return {
    schema: {
      description: 'Delete your share and its note from followers’ feeds.',
      parameters: objectSchema({ distribution_id: UUID_SCHEMA }),
    },
    meta: {
      audience: 'user',
      title: target === 'post_share' ? 'Act on Post' : 'Share RSS Feed Item',
      plan: 'plus',
      requiredScopes:
        target === 'post_share'
          ? ['posts:read', 'posts:write']
          : ['rss-feed-items:read', 'rss-feed-items:write'],
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
      api: [{ method: 'DELETE', path: '/api/v1/shares/:distributionId' }],
      outputSchema: successSchema({}),
    },
    function:
      currentUser =>
      async ({ distribution_id }, context) => {
        const user = await requireActiveToolUser(currentUser)
        getDelegatedToolAuthority(user, context)
        await deleteShare(user.id, distribution_id, target)
        return { success: true }
      },
  }
}

export const DISTRIBUTION_OUTPUT_SCHEMA = objectSchema({
  status: { const: 'accepted' },
  distribution_id: UUID_SCHEMA,
})

/** The share input, or the send input with its all or selected follower audience, for one target. */
export function distributionParameters(
  targetField: string,
  targetSchema: Record<string, unknown>,
  send: boolean,
) {
  const note = {
    type: 'string',
    description: `Optional plain-text note to followers. After trimming whitespace, use 1 to ${FOLLOWER_DISTRIBUTION_NOTE_MAX} Unicode code points. The current limit may be lower.`,
  }
  if (!send) {
    return {
      type: 'object',
      properties: { [targetField]: targetSchema, note },
      required: [targetField],
    }
  }
  return {
    type: 'object',
    oneOf: [
      {
        type: 'object',
        properties: { [targetField]: targetSchema, note, audience: { const: 'all_followers' } },
        required: [targetField, 'audience'],
      },
      {
        type: 'object',
        properties: {
          [targetField]: targetSchema,
          note,
          audience: { const: 'selected_followers' },
          recipient_user_ids: {
            type: 'array',
            items: userReferenceSchema,
            minItems: 1,
            maxItems: FOLLOWER_DISTRIBUTION_RECIPIENTS_MAX,
            uniqueItems: true,
          },
        },
        required: [targetField, 'audience', 'recipient_user_ids'],
      },
    ],
  }
}

/** Queue an accepted distribution; an enqueue failure is recorded on it before it is rethrown. */
export async function enqueueDistributionOrMarkFailed(
  result: FollowerDistributionAccepted,
): Promise<FollowerDistributionAccepted> {
  try {
    await enqueueProcessFollowerDistribution(result.distribution_id)
  } catch (err) {
    await markFollowerDistributionFailed(
      result.distribution_id,
      'Failed to enqueue follower distribution',
    )
    throw err
  }
  return result
}
