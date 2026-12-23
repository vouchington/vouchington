import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions/openrouter'
import { listEvalCases } from '@services/evals/case-reads'
import { archiveEvalCase } from '@services/evals/management'
import { response as workerResponse } from '@voucha/test-helpers/entities/eval-worker'
import { recordCommunityAgentPromptChange } from '../../../services/community-agent-prompt-audit/index.mts'
import { listCommunityAgentPromptHistory } from '@services/community-agent-prompts'
import { insertTestCommunityAgentPrompt } from '@voucha/test-helpers/entities/communities'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { savePersonalKey } from '@services/evals/provider-keys'
import { createPersonalSuite } from '@services/eval-runner/personal'
import { softDeleteTestUserAndWaitBeforeCommit } from '@voucha/test-helpers/entities/users-lifecycle'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { addEvalCase } from '@services/evals'
import { restrictEvalSource } from '../../../test-helpers/data-stores/psql/eval-runner.mts'
import { createClassifierFixture } from '../../../test-helpers/data-stores/psql/classifiers.mts'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { processEvalJob } from '@services/eval-runner'
import { randomBytes } from 'node:crypto'
import { evalConfig } from '@services/evals/config'
import { startEvalRunRetirement } from '@services/evals/retention'
import { vi, describe, expect, it, onTestFinished } from 'vitest'
import { setupModerator } from '@voucha/test-helpers/api/personal-evals'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
describe('personal eval controls', () => {
  it.each([false, true])('denies a non-moderator (administrator %s)', async administrator => {
    const { path } = await setupModerator(true)
    const request = createRequest()
    await request.authenticateAs(await createTestUser({ administrator }))
    await request.get(path).expect(403)
    await request
      .post(`${path}/suites`)
      .send({ rule: 'Dogs?', text: 'Dog', matches: true })
      .expect(403)
  })

  it('rejects foreign inputs and publishes revision scores only to community moderators', async () => {
    const { request, community, moderator, path } = await setupModerator(true)
    const other = await insertTestCommunity({ createdById: moderator.id, visibility: 'public' })
    async function revision(communityId: string) {
      const { id } = await insertTestCommunityAgentPrompt({
        communityId,
        createdById: moderator.id,
      })
      await recordCommunityAgentPromptChange(
        moderator.id,
        communityId,
        id,
        'created',
        {},
        { prompt: 'Dogs?' },
      )
      const { entries } = await listCommunityAgentPromptHistory(communityId, { promptId: id })
      return entries[0]!.id
    }
    const [own, foreign] = await Promise.all([revision(community.id), revision(other.id)])
    const post = await insertTestPost({
      createdById: moderator.id,
      communityId: other.id,
      slug: `eval-${crypto.randomUUID()}`,
      title: 'Dogs',
      markdown: 'A dog',
    })
    const add = (revisionId: string, source: object) =>
      request.post(`${path}/suites`).send({ revision_ids: [revisionId], matches: true, source })
    const text = { kind: 'custom', title: 'Example', body: 'Dog' }
    await add(foreign, text).expect(409)
    await add(own, { kind: 'post', id: post }).expect(409)
    await add(own, text).expect(403)
    expect((await request.get(path).expect(200)).body.sets).toEqual([])
    await createTestMembership({ user_id: moderator.id })
    expect(await claimCommunityClassifierSlot(moderator.id, community.id)).toBe('ok')
    const second = await revision(community.id)
    const { body } = await request
      .post(`${path}/suites`)
      .send({ revision_ids: [own, second], matches: true, source: text })
      .expect(200)
    const query = { set_id: body.id, pilot_id: body.pilot_id }
    const read = () => request.get(path).query(query).expect(200)
    expect((await read()).body).toEqual({ status: 'queued', revisions: [] })
    const scores = [
      { key: own, probability: 0.91 },
      { key: second, probability: 0.1 },
    ]
    const result = { ...workerResponse('openai'), output: { scores } }
    await processEvalJob(body.pilot_id, {
      checkCap: async () => null,
      decide: async () => ({ result }),
    })
    const published = (await read()).body
    expect(published.status).toBe('completed')
    expect(published.revisions).toHaveLength(2)
    for (const { key, probability } of scores) {
      const threshold = key === own ? 0.9099 : 0.0999
      const curve = expect.objectContaining({ upper: [expect.objectContaining({ threshold })] })
      expect(published.revisions).toContainEqual({ revision_id: key, score: probability, curve })
    }
    expect(JSON.stringify(published)).not.toContain('Dog')
    await insertTestCommunityMember({ communityId: other.id, userId: moderator.id, role: 'owner' })
    await request.get(`/api/v1/communities/${other.slug}/personal-evals`).query(query).expect(404)
    await request.authenticateAs(await createTestUser())
    await request.get(path).query(query).expect(403)
  })
  it.each(['createPersonalSuite', 'savePersonalKey'])(
    'blocks %s behind account deletion',
    async queryMarker => {
      vi.stubEnv(
        'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
        `test:base64url:${randomBytes(32).toString('base64url')}`,
      )
      onTestFinished(() => {
        vi.unstubAllEnvs()
      })
      const { moderator, community } = await setupModerator(true)
      const release = Promise.withResolvers<void>()
      const ready = Promise.withResolvers<void>()
      let holderProcessId = 0
      const deleting = softDeleteTestUserAndWaitBeforeCommit(
        moderator.id,
        release.promise,
        ready.resolve,
        async query => {
          holderProcessId = await getTestPostgresBackendProcessId(query)
        },
      )
      try {
        await ready.promise
        await expect(
          withTestOwnedPostgresWait(
            {
              holderProcessId,
              pool: 'write',
              lock: { kind: 'transaction' },
              queryMarker,
              releaseHolder: async () => {
                release.resolve()
                await deleting
              },
            },
            async waitForLock => {
              const creating =
                queryMarker === 'savePersonalKey'
                  ? savePersonalKey(
                      moderator.id,
                      'openai',
                      randomBytes(32).toString('hex'),
                      async () => true,
                    )
                  : createPersonalSuite(moderator, community.id, {
                      rule: 'Mentions dogs',
                      text: 'A cat',
                      matches: false,
                    })
              await waitForLock(creating)
              release.resolve()
              return creating
            },
          ),
        ).rejects.toMatchObject({ code: '23514' })
      } finally {
        release.resolve()
        await deleting
      }
    },
  )
  it.each(['private', 'restricted'])(
    'omits mixed, solely %s and empty suites',
    async visibility => {
      const { moderator, request, path, community } = await setupModerator(true)
      const { id } = await createPersonalSuite(moderator, community.id, {
        rule: 'Mentions dogs',
        text: 'A cat',
        matches: false,
      })
      const { postId } = await createClassifierFixture()
      await createTestMembership({ user_id: moderator.id })
      expect(await claimCommunityClassifierSlot(moderator.id, community.id)).toBe('ok')
      const { results } = await listEvalCases(moderator, id)
      const caseId = await addEvalCase(
        moderator,
        {
          evalSetId: id,
          source: { kind: 'custom', title: 'Example', body: 'A dog' },
          priority: 'medium',
          required: true,
          expectedLabels: ['a'],
          candidates: [{ key: 'a', title: 'Rule', body: 'Mentions dogs' }],
        },
        async () => undefined,
      )
      expect((await request.get(path).expect(200)).body.sets).toHaveLength(1)
      await restrictEvalSource(caseId, postId, visibility)
      expect((await request.get(path).expect(200)).body.sets).toEqual([])
      await archiveEvalCase(moderator, id, results[0]!.id)
      expect((await request.get(path).expect(200)).body.sets).toEqual([])
      await archiveEvalCase(moderator, id, caseId)
      expect((await request.get(path).expect(200)).body.sets).toEqual([])
    },
  )
  it('denies reads and saves when the moderator rollout is disabled', async () => {
    const { request, path } = await setupModerator(false)
    await request.get(path).expect(404)
    await request.put(path).send({}).expect(404)
  })
  it('allows a free moderator to list their keys and rejects invalid credentials without echoing them', async () => {
    const { request, path, moderator } = await setupModerator(true)
    const response = await request.get(path).expect(200)
    expect(response.body).toMatchObject({ keys: [], sets: [] })
    await request
      .post(`${path}/suites`)
      .send({ rule: 'Mentions dogs', text: 'A dog', matches: true, automod_action: 'approve' })
      .expect(200)
    const updated = await request.get(path).expect(200)
    expect(updated.body.sets).toHaveLength(1)
    const { results } = await listEvalCases(moderator, updated.body.sets[0].id)
    expect(results).toMatchObject([{ candidate_snapshot: [{ ruleQuestion: 'fits' }] }])
    const key = 'invalid credential containing spaces'
    const failure = await request.put(path).send({ provider: 'openai', api_key: key }).expect(400)
    expect(failure.text).not.toContain(key)
  })

  it('verifies, schedules and revokes a personal credential without returning it', async () => {
    const { request, path, moderator } = await setupModerator(true)
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { runs_per_set: 1 }))
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const encryptionKey = `test:base64url:${randomBytes(32).toString('base64url')}`
    vi.stubEnv('VOUCHA_STORED_SECRET_ENCRYPTION_KEYS', encryptionKey)
    const key = randomBytes(32).toString('hex')
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://generativelanguage.googleapis.com')
      .intercept({
        method: 'GET',
        path: `/v1beta/models/${GEMINI_DECISION_MODEL}`,
        headers: { 'x-goog-api-key': key },
      })
      .reply(200, { name: GEMINI_DECISION_MODEL })
    const saved = await fixture.run(async () =>
      request.put(path).send({ provider: 'gemini', api_key: key }).expect(200),
    )
    expect(saved.body.key).toStrictEqual({
      id: expect.any(String),
      provider: 'gemini',
      last_four: key.slice(-4),
    })
    const suite = await request
      .post(`${path}/suites`)
      .send({ rule: 'Mentions dogs', text: 'A cat', matches: false })
      .expect(200)
    const start = (key_id: string) => request.post(path).send({ set_id: suite.body.id, key_id })
    const mismatched = await savePersonalKey(moderator.id, 'openai', key, async () => true)
    await start(mismatched.id).expect(400)
    const run = await start(saved.body.key.id).expect(200)
    expect(run.text).not.toContain(key)
    const queued = await request.get(path).expect(200)
    expect(queued.body.sets[0].source_visibilities).toEqual(['custom'])
    expect(queued.body.sets[0].preview).toContain('Mentions dogs')
    const { classifier_slug, created_at } = queued.body.sets[0]
    expect(classifier_slug).toBe('community-moderation')
    expect(created_at).toMatch(/^\d{4}-/)
    expect(run.body).toStrictEqual({ id: expect.any(String) })
    const suiteFacts = { classifier_slug, created_at, set_id: suite.body.id }
    expect(queued.body.runs).toMatchObject([
      { id: run.body.id, ...suiteFacts, status: 'queued', model: GEMINI_DECISION_MODEL },
    ])
    // Publish in reverse submission order so the sweeper must use publication order.
    const newer = await start(saved.body.key.id).expect(200)
    const deps = { decisionFetch: () => Promise.reject(new Error('unavailable')) }
    // Ungraded provider errors leave round two undecided, so each job needs both steps.
    await processEvalJob(newer.body.id, deps)
    await processEvalJob(newer.body.id, deps)
    await processEvalJob(run.body.id, deps)
    expect((await request.get(path).expect(200)).body.runs).toContainEqual(
      expect.objectContaining({ id: run.body.id, status: 'running', model: GEMINI_DECISION_MODEL }),
    )
    await processEvalJob(run.body.id, deps)
    const { runs } = (await request.get(path).expect(200)).body
    const failed = { ...suiteFacts, status: 'failed', model: GEMINI_DECISION_MODEL, errors: 3 }
    expect(runs).toMatchObject([
      { id: run.body.id, ...failed },
      { id: newer.body.id, ...failed },
    ])
    await startEvalRunRetirement(suite.body.id)
    expect((await request.get(path).expect(200)).body.runs).toEqual([runs[0]])
    await request.delete(`/api/v1/my/eval-provider-keys/${saved.body.key.id}`).expect(200)
    await request.delete(`/api/v1/my/eval-provider-keys/${mismatched.id}`).expect(200)
    expect((await request.get(path).expect(200)).body.keys).toEqual([])
  })
})
