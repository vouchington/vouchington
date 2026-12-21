import { getStripeMembershipSourceIdentity } from '../../services/memberships/create-types.mts'
import { recordStripePurchaseCollisionReviews } from '../../services/memberships/ineligible-stripe-purchase-reversal/collision-review.mts'
import { createProviderMembershipSource } from '../../services/memberships/provider-source.mts'
import { bindStripePurchaseCollisionReviewSeed } from '../stripe-purchase-collision-review-seed.mts'
import { insertTestCrawler } from '../entities/crawlers.mts'
import {
  encodeDescendingCursorBefore,
  encodeUuidCursorBefore,
} from '../modules/pagination/uuid-cursors.mts'
import { encodeCursor, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import {
  insertTestUrlHostname,
  insertTestCommunity,
  acquireTestAiUsageDateReservation,
  insertTestAiUsageRecord,
} from '@voucha/test-helpers'
import { onTestFinished } from 'vitest'
import { loadEvalJobActor } from '../../services/evals/authorization.mts'
import { addEvalCase } from '../../services/evals/cases.mts'
import { createEvalSet } from '../../services/evals/sets.mts'
import type { PrivateUser } from '../../services/users/types.mts'
import {
  seedMoment,
  seedGlobalDecision,
  recordHumanTopicVotes,
  postSubject,
} from '@voucha/test-helpers/data-stores/psql/classifier-comparison-seeding'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { completedRun } from '@voucha/test-helpers/data-stores/psql/eval-runs'

export async function staffPaths(user: PrivateUser): Promise<Record<string, string>> {
  const crawlerHost = await insertTestUrlHostname({ hostname: `crawler-${user.id}.example.com` })
  await insertTestCrawler({ hostnameId: crawlerHost, description: 'Article extraction' })
  const { seedTestStripePurchaseCollisionReview } = bindStripePurchaseCollisionReviewSeed({
    getStripeMembershipSourceIdentity,
    createProviderMembershipSource,
    recordStripePurchaseCollisionReviews,
  })
  const { review } = await seedTestStripePurchaseCollisionReview()
  const reviewsAfter = encodeDescendingCursorBefore(
    review.id,
    'stripe-purchase-collision-reviews:id-desc',
  )
  const name = `blocked-${user.id}.example.com`
  await insertTestUrlHostname({ hostname: name, is_blocked: true })
  // Hostnames are unique. Seek to this name with an ID below the new UUIDv7.
  const after = encodeCursor({ name, id: '00000000-0000-7000-8000-000000000000' })
  const fixture = await createClassifierFixture()
  await fixture.activateClassifierConfigurations()
  const { classifierId, topicCandidateId: candidateId, promptVersionId } = fixture
  await seedGlobalDecision(fixture, { probability: 0.9, at: seedMoment(0) })
  await recordHumanTopicVotes(postSubject(fixture), fixture.topicId, [1])
  const actor = await loadEvalJobActor(user.id)
  const evalSetId = await createEvalSet(actor, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  const caseId = await addEvalCase(actor, {
    evalSetId,
    source: { kind: 'custom', title: 'Topic classification', body: 'An article about travel.' },
    candidates: [{ key: candidateId, title: 'Travel', body: 'Does the article discuss travel?' }],
    expectedLabels: [candidateId],
    priority: 'high',
    required: true,
  })
  const bounds = { lower: 0.25, upper: 0.75 }
  const runId = await completedRun(
    user.id,
    evalSetId,
    [{ id: caseId, expected_labels: [candidateId], priority: 'high', required: true }],
    [
      {
        prompt_version_id: promptVersionId,
        provider: 'openai',
        model: 'fixture',
        provider_batch_ids: [],
        is_production_equivalent: true,
        effective_bounds: {
          default: bounds,
          candidates: { [candidateId]: { candidate_id: candidateId, ...bounds } },
        },
      },
    ],
    [
      {
        eval_case_id: caseId,
        prompt_version_id: promptVersionId,
        candidate_scores: { [candidateId]: 0.95 },
      },
    ],
  )
  const classifier = `/api/v1/admin/classifiers/${classifierId}`
  const windowQuery = `from=${seedMoment(-6).toISOString()}&to=${seedMoment(6).toISOString()}`
  const base = `/api/v1/evals/${evalSetId}`
  return {
    // The in-process growth cache is keyed by range. Keep the staff default independent.
    '/api/v1/growth-metrics': '/api/v1/growth-metrics?range=7d',
    '/api/v1/crawlers': `/api/v1/crawlers?hostname_id=${crawlerHost}`,
    '/api/v1/admin/membership-stripe-purchase-collision-reviews': `/api/v1/admin/membership-stripe-purchase-collision-reviews?limit=1&after=${encodeURIComponent(reviewsAfter)}`,
    '/api/v1/hostnames/blocked': `/api/v1/hostnames/blocked?limit=1&after=${encodeURIComponent(after)}`,
    '/api/v1/admin/classifiers/:classifierId/candidates': `${classifier}/candidates`,
    '/api/v1/admin/classifiers/:classifierId/candidates/:candidateId/thresholds': `${classifier}/candidates/${candidateId}/thresholds`,
    '/api/v1/admin/classifiers/:classifierId/human-vote-comparison': `${classifier}/human-vote-comparison?${windowQuery}`,
    '/api/v1/evals/:setId/cases': `${base}/cases`,
    '/api/v1/evals/:setId/runs': `${base}/runs`,
    '/api/v1/evals/:setId/runs/:runId': `${base}/runs/${runId}`,
    '/api/v1/evals/:setId/runs/:runId/:promptId/thresholds': `${base}/runs/${runId}/${promptVersionId}/thresholds?candidateId=${candidateId}`,
  }
}

export async function aiCostsPath(actorId: string) {
  const community = await insertTestCommunity({ createdById: actorId })
  const reservation = await acquireTestAiUsageDateReservation()
  onTestFinished(() => reservation.release())
  await insertTestAiUsageRecord(reservation, { communityId: community.id, costMicrounits: 25 })
  const { id } = decodeUuidCursor(
    encodeUuidCursorBefore(community.id),
    isSimpleCursor,
    'Invalid community predecessor',
  )
  const after = encodeCursor({ id, total_cost_microunits: '25' })
  return `/api/v1/admin/ai-costs?limit=1&after=${encodeURIComponent(after)}`
}
