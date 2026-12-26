import { createHash } from 'node:crypto'
import { createRandomString, createTestUser, insertTestCommunity } from '@voucha/test-helpers'
import { setPostClassifierToggleForTest } from '@voucha/test-helpers/entities/post-classifier-toggles'
import {
  POST_CLASSIFIER_PROMPT,
  POST_CLASSIFIER_REMOTE_QUESTIONS,
} from '@voucha/types/entities/post-classifier'
import generateSeedPostClassifierSQL from '@data-stores/psql/config-driven/0635-00-03-seed-post-classifier'
import {
  getPostClassifierSeedState,
  replacePostClassifierThreshold,
  rotatePostClassifierPrompt,
  setPostClassifierCandidateDeletedForTest,
} from '@voucha/test-helpers/data-stores/psql/post-classifier/seed'
import { acquirePostClassifierSeedTestLock } from '@voucha/test-helpers/data-stores/psql/post-classifier/seed-lock'
import { runSeedSqlForTest } from '@voucha/test-helpers/data-stores/psql/post-classifier/execution'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { resolvePostClassifierConfiguration } from './configuration.mts'

describe('current post classifier configuration (real PG and Valkey)', () => {
  let releaseSeedLock: (() => Promise<void>) | undefined
  beforeAll(async () => {
    releaseSeedLock = (await acquirePostClassifierSeedTestLock()).release
    await runSeedSqlForTest(generateSeedPostClassifierSQL())
  })
  afterAll(async () => releaseSeedLock?.())

  it('returns no work when no label is enabled', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `c5-none-${createRandomString(8)}`,
    })
    await expect(resolvePostClassifierConfiguration(community.id)).resolves.toBeNull()
  })

  it('binds only enabled remote questions and changes identity with primary toggles', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `c5-remote-${createRandomString(8)}`,
    })
    await setPostClassifierToggleForTest(community.id, 'self-promotion', true)
    const original = await resolvePostClassifierConfiguration(community.id)
    await setPostClassifierToggleForTest(community.id, 'self-promotion', false)
    await setPostClassifierToggleForTest(community.id, 'marketplace', true)
    const marketplace = await resolvePostClassifierConfiguration(community.id)
    expect(marketplace?.configurationSha256).not.toEqual(original?.configurationSha256)
    expect(marketplace!.configurationSha256.toString('hex')).toBe(
      createHash('sha256').update(marketplace!.configurationJson).digest('hex'),
    )
    expect(
      marketplace?.configuration.remote.questions.map(question => question.questionId),
    ).toEqual(
      POST_CLASSIFIER_REMOTE_QUESTIONS.filter(q => q.logicalSlug === 'marketplace').map(
        q => q.questionId,
      ),
    )
    expect(
      marketplace?.configuration.remote.questions.every(question => question.thresholdId),
    ).toBe(true)
    expect(marketplace?.configuration.remote.prompt).toContain('Marketplace:')
  })

  it('fingerprints the current candidate threshold revision and fails closed for a missing candidate', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `c5-revision-${createRandomString(8)}`,
    })
    await setPostClassifierToggleForTest(community.id, 'self-promotion', true)
    const before = await resolvePostClassifierConfiguration(community.id)
    const state = await getPostClassifierSeedState()
    const candidate = state.candidates.find(row => row.topicSlug === 'self-promotion')!
    try {
      await replacePostClassifierThreshold(
        candidate.candidateId,
        state.activePromptIds[0]!,
        0.31,
        0.81,
      )
      const changed = await resolvePostClassifierConfiguration(community.id)
      expect(changed?.configurationSha256).not.toEqual(before?.configurationSha256)
      expect(changed?.configuration.remote.questions[0]).toMatchObject({
        lower: 0.31,
        upper: 0.81,
      })
      await setPostClassifierCandidateDeletedForTest(candidate.candidateId, true)
      await expect(resolvePostClassifierConfiguration(community.id)).rejects.toThrow(
        'candidate or threshold is missing',
      )
    } finally {
      await setPostClassifierCandidateDeletedForTest(candidate.candidateId, false)
      await replacePostClassifierThreshold(
        candidate.candidateId,
        state.activePromptIds[0]!,
        0.25,
        0.75,
      )
    }
  })

  it('rejects prompt drift while pinning the active row model and provider', async () => {
    const owner = await createTestUser()
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `c5-prompt-${createRandomString(8)}`,
    })
    await setPostClassifierToggleForTest(community.id, 'self-promotion', true)
    const seed = generateSeedPostClassifierSQL()
    try {
      await rotatePostClassifierPrompt('mismatched policy')
      await expect(resolvePostClassifierConfiguration(community.id)).rejects.toThrow(
        'does not match the fixed catalog',
      )
      await rotatePostClassifierPrompt(POST_CLASSIFIER_PROMPT, null)
      const resolved = await resolvePostClassifierConfiguration(community.id)
      expect(resolved?.configuration.remote).toMatchObject({
        modelName: 'gpt-6-luna',
        modelProvider: 'openai',
      })
      await rotatePostClassifierPrompt(POST_CLASSIFIER_PROMPT)
      await expect(resolvePostClassifierConfiguration(community.id)).resolves.not.toBeNull()
    } finally {
      await rotatePostClassifierPrompt('temporary cleanup prompt')
      await runSeedSqlForTest(seed)
    }
  })
})
