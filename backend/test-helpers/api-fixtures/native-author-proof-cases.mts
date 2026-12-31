import type { ApiFixtureCase } from './types.mts'

// Separate posts: an outstanding staff request and an unsolicited attachment.
export const nativeAuthorProofApiFixtureCases: ApiFixtureCase[] = [
  { postId: '70000000-0000-7000-8000-000000005541', hasProof: false },
  { postId: '70000000-0000-7000-8000-000000005542', hasProof: true },
].map(({ postId, hasProof }): ApiFixtureCase => ({
  id: `native.posts.author-proof.${hasProof ? 'attached' : 'requested'}`,
  method: 'GET',
  path: `/api/v1/posts/${postId}/proof`,
  route: { routeTemplate: '/api/v1/posts/:postId/proof', pathParams: { postId } },
  auth: 'fixture-user',
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  pending: true,
  status: 200,
  body: {
    hasProof,
    proofRequestedUntil: hasProof ? null : '2026-01-04T00:00:00.000Z',
    proofVerified: false,
    proofId: null,
    proofFacts: null,
    canVerify: false,
    legalHold: false,
  },
  migratedFrom: ['backend/api/v1/posts/__tests__/post-proof.test.mts'],
}))
