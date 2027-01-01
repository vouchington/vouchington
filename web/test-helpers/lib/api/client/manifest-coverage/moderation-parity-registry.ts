import type { ManifestEndpoint } from './endpoint-registry'

const disputePath = '/api/v1/disputes/00000000-0000-7000-8000-000000000201'
const reportJudgementRunPath =
  '/api/v1/reports/019f6559-6b31-7171-b5b1-ccd9d702c45e/judgements/00000000-0000-7000-8000-000000000303'
const appealResolutionRunPath =
  '/api/v1/appeals/00000000-0000-7000-8000-000000000102/resolution-drafts/00000000-0000-7000-8000-000000000306'
const removedPostsPageTwoCursor =
  'eyJ0aW1lc3RhbXAiOiIyMDI2LTA3LTAxVDA5OjAwOjAwLjAwMDAwMFoiLCJ0aWVyIjowLCJpZCI6IjAwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDIwMSIsInNjb3BlIjoidXNlci1yZW1vdmVkLXBvc3RzOjAwMDAwMDAwLTAwMDAtNzAwMC04NzAwLTAwMDAwMDAwMDEwMTpyZW1vdmVkLWRlc2Mta2luZC1kZXNjLXBvc3QtZGVzYzp2MiJ9'

const deletePost = {
  method: 'DELETE',
  path: '/api/v1/posts/019e8300-5e60-7000-8000-000000000000',
} as const

export const moderationParityEndpointRegistry: Record<string, ManifestEndpoint> = {
  'native.moderation.delete-post.deleted': { ...deletePost, query: { expected_removed: 'true' } },
  'native.moderation.delete-post.removed-from-community': deletePost,
  'native.moderation.report-detail.saved': {
    method: 'GET',
    path: '/api/v1/reports/019f6559-6b31-7171-b5b1-ccd9d702c45e',
  },
  'native.moderation.report-detail.pending': {
    method: 'GET',
    path: '/api/v1/reports/019f6559-6b31-7171-b5b1-ccd9d702c45e',
  },
  'native.moderation.report-judgement-run.pending': {
    method: 'GET',
    path: reportJudgementRunPath,
  },
  'native.moderation.report-judgement-run.succeeded': {
    method: 'GET',
    path: reportJudgementRunPath,
  },
  'native.moderation.report-judgement-run.failed': {
    method: 'GET',
    path: reportJudgementRunPath,
  },
  'native.moderation.report-judgement-run.expired': {
    method: 'GET',
    path: reportJudgementRunPath,
  },
  'native.moderation.appeals.resolution-draft-run.active': {
    method: 'GET',
    path: appealResolutionRunPath,
  },
  'native.moderation.appeals.resolution-draft-run.succeeded': {
    method: 'GET',
    path: appealResolutionRunPath,
  },
  'native.moderation.appeals.resolution-draft-run.failed': {
    method: 'GET',
    path: appealResolutionRunPath,
  },
  'native.moderation.appeals.resolution-draft-run.expired': {
    method: 'GET',
    path: appealResolutionRunPath,
  },
  'native.moderation.appeals.member.default': {
    method: 'GET',
    path: '/api/v1/appeals',
    query: { limit: '25', status: 'pending' },
  },
  'native.moderation.appeals.member.page-2': {
    method: 'GET',
    path: '/api/v1/appeals',
    query: {
      after: Buffer.from(
        JSON.stringify({
          id: '00000000-0000-7000-8000-000000000102',
          scope: 'appeals:pending:user-1:id-desc',
        }),
      ).toString('base64url'),
      limit: '25',
      status: 'pending',
    },
  },
  'native.moderation.appeals.member.resolved': {
    method: 'GET',
    path: '/api/v1/appeals',
    query: { limit: '25', status: 'resolved' },
  },
  'native.moderation.appeals.detail.member.default': {
    method: 'GET',
    path: '/api/v1/appeals/00000000-0000-7000-8000-000000000102',
  },
  'native.moderation.appeals.detail.member.sent': {
    method: 'GET',
    path: '/api/v1/appeals/00000000-0000-7000-8000-000000000102',
  },
  'native.moderation.appeals.create.member.default': {
    method: 'POST',
    path: '/api/v1/appeals',
    requestBody: { target_type: 'suspension', appeal_reason: '[other] Please review this again.' },
  },

  'native.moderation.disputes.detail.default': {
    method: 'GET',
    path: disputePath,
  },
  'native.moderation.disputes.detail.member.default': {
    method: 'GET',
    path: disputePath,
  },
  'native.moderation.disputes.update.default': {
    method: 'PATCH',
    path: disputePath,
    requestBody: {
      internal_notes: 'Reviewed against the content policy.',
      public_response: 'We reviewed your dispute.',
    },
  },
  'native.moderation.disputes.approval.default': {
    method: 'POST',
    path: `${disputePath}/approval`,
    requestBody: { public_response: 'We reviewed your dispute.' },
  },
  'native.moderation.disputes.delivery.default': {
    method: 'POST',
    path: `${disputePath}/delivery`,
  },
  'native.moderation.disputes.resolution.remove': {
    method: 'POST',
    path: `${disputePath}/resolution`,
    requestBody: { action: 'remove' },
  },
  'native.moderation.disputes.resolution.annotate': {
    method: 'POST',
    path: `${disputePath}/resolution`,
    requestBody: {
      action: 'annotate',
    },
  },
  'native.moderation.disputes.resolution.dismiss': {
    method: 'POST',
    path: `${disputePath}/resolution`,
    requestBody: { action: 'dismiss' },
  },
  'native.moderation.disputes.resolution-drafts.default': {
    method: 'POST',
    path: `${disputePath}/resolution-drafts`,
  },
  'native.moderation.exposure.default': {
    method: 'GET',
    path: '/api/v1/moderation/exposure',
  },
  'native.moderation.reveals.default': {
    method: 'POST',
    path: '/api/v1/moderation/reveals',
    requestBody: {
      postId: '00000000-0000-7000-8000-000000000301',
      surface: 'review_queue',
    },
  },
  'native.moderation.removed-posts.default': {
    method: 'GET',
    path: '/api/v1/my/removed-posts',
    query: { include_platform: 'true', limit: '25' },
  },
  'native.moderation.removed-posts.page-2': {
    method: 'GET',
    path: '/api/v1/my/removed-posts',
    query: {
      after: removedPostsPageTwoCursor,
      include_platform: 'true',
      limit: '25',
    },
  },
}
