import {
  parseSendFollowersInput,
  sendPostToFollowers,
  sharePostWithFollowers,
  type FollowerDistributionAccepted,
  type SendFollowersInput,
} from '@services/follower-distributions'
import { markRead, markUnread } from '@services/read-states'
import { assertPostReadStateTarget } from '@services/posts/authorization'
import type { MergedToolSource } from '../create-merged-tool.mts'
import { postReferenceSchema, postActionMeta } from './meta.mts'
import { getDelegatedToolAuthority } from '../delegated-authority.mts'
import {
  DISTRIBUTION_OUTPUT_SCHEMA,
  distributionParameters,
  enqueueDistributionOrMarkFailed,
} from '../follower-distribution/tool-support.mts'
import { requireActiveToolUser } from '../private-user.mts'
import { canonicalEntityIds, MISSING_REFERENCE_ID } from '@services/entity-references'
import { successSchema } from '@vouchington/mcp-server/schema'

type DistributionArgs = { id: string } & Partial<SendFollowersInput>

function distributionSource(
  send: boolean,
): MergedToolSource<DistributionArgs, FollowerDistributionAccepted> {
  return {
    schema: {
      description: send
        ? 'Send a post to all or selected current followers, at most once per day.'
        : 'Share a post with your followers, at most once per day.',
      parameters: distributionParameters('id', postReferenceSchema, send),
    },
    meta: postActionMeta(
      [{ method: 'POST', path: `/api/v1/posts/:idOrSlug/${send ? 'sends' : 'shares'}` }],
      DISTRIBUTION_OUTPUT_SCHEMA,
    ),
    function: currentUser => async (args, invocationContext) => {
      const user = await requireActiveToolUser(currentUser)
      getDelegatedToolAuthority(user, invocationContext)
      const { id, ...body } = args
      const recipientUserIds = 'recipient_user_ids' in body ? body.recipient_user_ids : undefined
      const resolvedBody = Array.isArray(recipientUserIds)
        ? {
            ...body,
            recipient_user_ids: (await canonicalEntityIds('user', recipientUserIds)).map(
              userId => userId ?? MISSING_REFERENCE_ID,
            ),
          }
        : body
      if (!send)
        return enqueueDistributionOrMarkFailed(await sharePostWithFollowers(user, id, body.note))
      // Deferred, so a post that cannot be sent answers before invalid input, as in REST.
      return enqueueDistributionOrMarkFailed(
        await sendPostToFollowers(user, id, () => parseSendFollowersInput(resolvedBody)),
      )
    },
  }
}

export const sharePostSource = distributionSource(false)
export const sendPostSource = distributionSource(true)

function readStateSource(read: boolean): MergedToolSource<{ id: string }, { success: true }> {
  return {
    schema: {
      description: read ? 'Mark a post you can see read.' : 'Mark a post you can see unread.',
      parameters: {
        type: 'object',
        properties: { id: postReferenceSchema },
        required: ['id'],
      },
    },
    meta: postActionMeta(
      [{ method: read ? 'PUT' : 'DELETE', path: '/api/v1/posts/:id/read' }],
      successSchema({}),
    ),
    function: currentUser => async (args, invocationContext) => {
      const user = await requireActiveToolUser(currentUser)
      getDelegatedToolAuthority(user, invocationContext)
      await assertPostReadStateTarget(user, args.id)
      await (read ? markRead : markUnread)(user.id, 'post', args.id)
      return { success: true }
    },
  }
}

export const markPostReadSource = readStateSource(true)
export const markPostUnreadSource = readStateSource(false)
