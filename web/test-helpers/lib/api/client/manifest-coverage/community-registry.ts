import type { ManifestEndpoint } from './endpoint-registry'

const endpoint = (path: string, query?: Record<string, string>): ManifestEndpoint => ({
  method: 'GET',
  path,
  query,
})

export const communityEndpointRegistry: Record<string, ManifestEndpoint> = {
  'native.communities.moderation-queue.held.default': endpoint(
    '/api/v1/communities/test-community/moderation-queue',
    { limit: '1', source: 'community_review' },
  ),
  'native.communities.moderation-queue.waiting': endpoint(
    '/api/v1/communities/test-community/moderation-queue',
    { limit: '2', source: 'community_review' },
  ),
  'native.community.pending-reports.waiting': endpoint(
    '/api/v1/communities/fixture-community/reports/pending',
    { limit: '1', sort: 'created_at_desc' },
  ),
  'web.communities.modmail-thread.default': endpoint(
    '/api/v1/communities/test-community/modmail/00000000-0000-7000-8000-000000000501',
  ),
  'web.communities.modmail.names': endpoint('/api/v1/communities/test-community/modmail'),
  'web.communities.restrictions.active': endpoint(
    '/api/v1/communities/test-community/restrictions',
    { status: 'active' },
  ),
  'web.communities.restrictions.past': endpoint('/api/v1/communities/test-community/restrictions', {
    status: 'past',
  }),
  'web.communities.modmail.page-2': endpoint('/api/v1/communities/test-community/modmail', {
    after:
      'eyJ0aW1lc3RhbXAiOiIyMDI2LTA3LTAxVDEyOjAwOjAwLjAwMDAwMFoiLCJpZCI6IjAwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDUwMSJ9',
    limit: '25',
  }),
  'web.communities.modmail-messages.page-2': endpoint(
    '/api/v1/communities/test-community/modmail/00000000-0000-7000-8000-000000000501/messages',
    {
      after: 'eyJpZCI6IjAwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDYwMSJ9',
      limit: '25',
    },
  ),
  'web.communities.saved-replies.page-2': endpoint(
    '/api/v1/communities/test-community/saved-replies',
    {
      after: 'eyJyYW5raW5nIjowLCJpZCI6IjAwMDAwMDAwLTAwMDAtNzAwMC04MDAwLTAwMDAwMDAwMDcwMSJ9',
      limit: '25',
    },
  ),
}
