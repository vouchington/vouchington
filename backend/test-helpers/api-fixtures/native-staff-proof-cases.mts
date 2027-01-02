import { serializePostProofFacts } from '@ts-shared/utils/post-proof-facts'
import type { ApiFixtureCase } from './types.mts'

const postId = '70000000-0000-7000-8000-000000005543'
const proofId = '70000000-0000-7000-8000-000000005544'
const path = `/api/v1/posts/${postId}/proof`

export const nativeStaffProofApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.posts.staff-proof.review',
    method: 'GET',
    path,
    route: { routeTemplate: '/api/v1/posts/:postId/proof', pathParams: { postId } },
    auth: 'fixture-admin',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    pending: true,
    status: 200,
    body: {
      hasProof: true,
      proofRequestedUntil: null,
      proofVerified: false,
      proofId,
      proofFacts: serializePostProofFacts({
        review_topic_ratings: [
          { topic_id: '70000000-0000-7000-8000-000000005546', rating: 5 },
          { topic_id: '70000000-0000-7000-8000-000000005545', rating: 3 },
        ],
      }),
      canVerify: true,
      legalHold: false,
    },
    migratedFrom: ['backend/api/v1/posts/__tests__/post-proof.test.mts'],
  },
  {
    id: 'native.posts.staff-proof.verify',
    method: 'POST',
    path: `${path}/verify`,
    route: { routeTemplate: '/api/v1/posts/:postId/proof/verify', pathParams: { postId } },
    auth: 'fixture-admin',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    pending: true,
    requestBody: { proofId },
    status: 204,
    body: null,
    migratedFrom: ['backend/api/v1/posts/__tests__/post-proof.test.mts'],
  },
]
