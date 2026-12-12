import { settleVoteRouteOperations } from '@voucha/test-helpers/settle-vote-route-operations'
import { describe, it, expect, beforeEach, onTestFinished } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import type { Context } from '@jongleberry/api-server'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestUserDirect,
  createTestUserWithAge,
  insertTestTopic,
  CONTRIBUTING_USER_AGE_MS,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { observeOwnedVoteRouteAdmissions } from '@voucha/test-helpers/owned-vote-route-admissions'
import {
  EMAIL_VERIFICATION_REQUIRED,
  OFFICIAL_ACCOUNT_TRUST_SIGNAL_FORBIDDEN,
} from '@modules/on-error/error-codes'
import { createVoteHandler } from './election-vote-handler.mts'
import { getUserTagTopics } from '@services/topics/user-tag-topics'
import {
  consumeVoteRelationQuota,
  getVoteRelationQuota,
} from '@services/contribution-gating/vote-relation-admission'
import { getTopicElectionVote } from '@services/elections-votes/topic'

describe('election-vote-handler', () => {
  let user: PrivateUser
  let adminUser: PrivateUser
  let topicId: string
  let ownedWork: Awaited<ReturnType<typeof observeOwnedVoteRouteAdmissions>>

  function randomSlug(prefix: string): string {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }

  beforeEach(async () => {
    topicId = ''
    ownedWork = await observeOwnedVoteRouteAdmissions(
      data =>
        typeof data === 'object' &&
        data !== null &&
        (('electionId' in data && data.electionId === topicId) ||
          ('topicId' in data && data.topicId === topicId) ||
          ('entityId' in data && data.entityId === topicId)),
    )
    onTestFinished(ownedWork)
    user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    adminUser = await createTestUser({ administrator: true })
    topicId = await insertTestTopic({
      name: `Vote Handler Test ${randomSlug('topic')}`,
      slug: randomSlug('vote-handler-test'),
      createdById: adminUser.id,
    })
  })
  describe('createVoteHandler (via PUT /api/v1/topics/:id/vote)', () => {
    it('returns 415 when Content-Type is not JSON', async () => {
      const request = createRequest()
      await request.authenticateAs(user)
      await request
        .put(`/api/v1/topics/${topicId}/vote`)
        .set('Content-Type', 'text/plain')
        .send('choice=like')
        .expect(415)
    })
    it('returns 422 for non-UUID id', async () => {
      const request = createRequest()
      await request.authenticateAs(user)
      await request.put('/api/v1/topics/not-a-uuid/vote').send({ choice: 'like' }).expect(422)
    })

    it('returns 404 for non-existent entity', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request.put(`/api/v1/topics/${uuidv7()}/vote`).send({ choice: 'like' }).expect(404)
    })

    it('returns 422 when choice field is missing', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request.put(`/api/v1/topics/${topicId}/vote`).send({}).expect(422)
    })

    it('consumes the route rate limit before parsing the body', async () => {
      const parseError = new Error('malformed JSON')
      let routeRateLimitCalls = 0
      const handler = createVoteHandler({
        rateLimitPrefix: `vote-handler-order-${crypto.randomUUID()}`,
        entityType: 'topic',
        routeKey: 'PUT:/api/v1/topics/:id/vote',
        upsertVotes: async () => [],
        getEntity: async () => ({ id: topicId }),
        entityNotFoundMessage: 'Topic not found',
      })
      const ctx = {
        params: { id: topicId },
        assert: (condition: unknown) => {
          if (!condition) throw new Error('assertion failed')
        },
        getCurrentUser: async () => user,
        request: {
          json: async () => {
            throw parseError
          },
        },
        applyRouteRateLimit: async () => {
          routeRateLimitCalls++
        },
      } as unknown as Context

      await expect(handler(ctx)).rejects.toBe(parseError)
      expect(routeRateLimitCalls).toBe(1)
    })

    it('returns no content when the persistence layer has no accepted vote', async () => {
      const handler = createVoteHandler({
        rateLimitPrefix: `vote-handler-empty-result-${crypto.randomUUID()}`,
        entityType: 'topic',
        routeKey: 'PUT:/api/v1/topics/:id/vote',
        upsertVotes: async () => [],
        getEntity: async () => ({ id: topicId }),
        entityNotFoundMessage: 'Topic not found',
      })
      let status: number | undefined
      const ctx = {
        params: { id: topicId },
        ip: '127.0.0.1',
        req: { headers: {} },
        assert: (condition: unknown) => {
          if (!condition) throw new Error('assertion failed')
        },
        getCurrentUser: async () => user,
        getSessionTokenData: async () => ({}),
        request: { json: async () => ({ choice: 'like' }) },
        applyRouteRateLimit: async () => {},
        setStatus: (nextStatus: number) => {
          status = nextStatus
        },
      } as unknown as Context

      await handler(ctx)

      expect(status).toBe(204)
    })

    it('returns 422 when body is null', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request
        .put(`/api/v1/topics/${topicId}/vote`)
        .set('Content-Type', 'application/json')
        .send('null')
        .expect(422)
    })

    it('rejects numeric and cross-policy choices', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request.put(`/api/v1/topics/${topicId}/vote`).send({ score: 1 }).expect(422)
      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'support' }).expect(422)
    })

    it('returns 204 on a successful semantic vote', async () => {
      ownedWork.requireAdmission('elections')
      const request = createRequest()
      await request.authenticateAs(user)

      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'like' }).expect(204)
    })

    it('shares the final two daily slots between a vote and a user tag', async () => {
      ownedWork.requireAdmission('elections')
      const target = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
      const [first, second] = await getUserTagTopics()
      const request = createRequest()
      await request.authenticateAs(user)
      for (let i = 0; i < 8; i++) await consumeVoteRelationQuota(user.id, false, null)
      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'vouch' }).expect(204)
      const path = `/api/v1/entity-relations/user/${target.id}/category/topic`
      await request.post(path).send({ objectId: first!.id }).expect(201)
      const denied = await request.post(path).send({ objectId: second!.id }).expect(429)
      expect(denied.body.code).toBe('CONTRIBUTION_QUOTA_EXCEEDED')
      expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0)
      const status = await request.get('/api/v1/my/contribution-status').expect(200)
      expect(status.body.daily_quota).toEqual({ used: 10, limit: 10 })
    })

    it('does not consume contribution quota for an immediate same-choice retry', async () => {
      ownedWork.requireAdmission('elections')
      const request = createRequest()
      await request.authenticateAs(user)

      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'vouch' }).expect(204)
      const afterFirstVote = await getVoteRelationQuota(user.id, false, null)
      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'vouch' }).expect(204)
      const afterRetry = await getVoteRelationQuota(user.id, false, null)
      expect(afterFirstVote.used).toBe(1)
      expect(afterRetry.used).toBe(afterFirstVote.used)
    })

    it('keeps the effective vote correct for concurrent identical votes', async () => {
      ownedWork.requireAdmission('elections')
      const [firstRequest, secondRequest] = [createRequest(), createRequest()]
      await settleVoteRouteOperations([
        firstRequest.authenticateAs(user),
        secondRequest.authenticateAs(user),
      ])
      await settleVoteRouteOperations([
        firstRequest.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'disavow' }).expect(204),
        secondRequest.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'disavow' }).expect(204),
      ])
      await expect(getTopicElectionVote(user.id, topicId)).resolves.toMatchObject({
        choice: 'disavow',
      })
      const { used } = await getVoteRelationQuota(user.id, false, null)
      expect([1, 2]).toContain(used) // best effort: an overlapping duplicate may be charged too
    })

    it('returns 403 with OFFICIAL_ACCOUNT_TRUST_SIGNAL_FORBIDDEN for official accounts', async () => {
      const request = createRequest()
      await request.authenticateAs(adminUser)

      const response = await request
        .put(`/api/v1/topics/${topicId}/vote`)
        .send({ choice: 'like' })
        .expect(403)
      expect(response.body.code).toBe(OFFICIAL_ACCOUNT_TRUST_SIGNAL_FORBIDDEN)
      expect(response.body.message).toBe(
        'Official and automated accounts cannot create community trust signals.',
      )
    })

    it('returns 204 on dislike and then Neutral retract', async () => {
      ownedWork.requireAdmission('elections')
      const request = createRequest()
      await request.authenticateAs(user)

      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'dislike' }).expect(204)
      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'neutral' }).expect(204)
    })

    it('allows a fresh verified-email account to vote', async () => {
      ownedWork.requireAdmission('elections')
      const freshUser = await createTestUser()
      const request = createRequest()
      await request.authenticateAs(freshUser)

      await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'like' }).expect(204)
    })

    it('returns 403 with EMAIL_VERIFICATION_REQUIRED for account without verified email', async () => {
      const noEmailUser = await createTestUserDirect()
      const request = createRequest()
      await request.authenticateAs(noEmailUser)

      const response = await request
        .put(`/api/v1/topics/${topicId}/vote`)
        .send({ choice: 'like' })
        .expect(403)
      expect(response.body.code).toBe(EMAIL_VERIFICATION_REQUIRED)
      expect(response.body.message).toBe(
        'A verified non-disposable email address is required to vote.',
      )
    })

    it('returns 429 when rate limit is exceeded', async () => {
      ownedWork.requireAdmission('elections')
      // Use a dedicated user so rate limit keys are unique per test run
      const rateLimitUser = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
      const request = createRequest()
      await request.authenticateAs(rateLimitUser)

      for (let i = 0; i < 30; i++) {
        await request.put(`/api/v1/topics/${topicId}/vote`).send({ choice: 'like' })
      }
      const limited = await request
        .put(`/api/v1/topics/${topicId}/vote`)
        .send({ choice: 'like' })
        .expect(429)
      expect(limited.headers['retry-after']).toBe('60')
    })
  })

  // Tests preAssertAccess enforcement via agent-moderation route (admin-only)
  describe('createVoteHandler preAssertAccess (via PUT /api/v1/agent-moderations/:id/vote)', () => {
    it('returns 403 when non-admin (preAssertAccess runs before entity lookup)', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request
        .put(`/api/v1/agent-moderations/${uuidv7()}/vote`)
        .send({ choice: 'like' })
        .expect(403)
    })
  })
})
