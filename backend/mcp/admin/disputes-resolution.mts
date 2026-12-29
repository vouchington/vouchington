import {
  resolveReviewDisputeRemove,
  resolveReviewDisputeAnnotate,
  dismissReviewDispute,
} from '@services/review-disputes'
import { createAdminTool, adminInput, UUID_INPUT } from './create-admin-tool.mts'
import { adminRouteOutputSchema } from './output-schema.mts'

export const resolveReviewDisputeTool = createAdminTool<{
  id: string
  action: 'remove' | 'annotate' | 'dismiss'
}>({
  name: 'resolve_review_dispute',
  description:
    'Resolve a delivered dispute. Annotate publishes the delivered response verbatim. Agent decisions are audited without creating training feedback.',
  scope: 'moderation:approve',
  api: { method: 'POST', path: '/api/v1/disputes/:id/resolution' },
  parameters: adminInput(
    {
      id: UUID_INPUT,
      action: { type: 'string', enum: ['remove', 'annotate', 'dismiss'] },
    },
    ['id', 'action'],
  ),
  outputSchema: adminRouteOutputSchema(
    { method: 'POST', path: '/api/v1/disputes/:id/resolution' },
    'staff',
  ),
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  run: async (user, { id, action }) => {
    return {
      dispute: await (action === 'remove'
        ? resolveReviewDisputeRemove(user.id, id, 'agent', user)
        : action === 'annotate'
          ? resolveReviewDisputeAnnotate(user.id, id, 'agent', user)
          : dismissReviewDispute(user.id, id, 'agent', user)),
    }
  },
})
