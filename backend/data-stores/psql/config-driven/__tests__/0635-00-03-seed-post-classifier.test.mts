import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  POST_CLASSIFIER_POLICY_PROMPT,
  POST_CLASSIFIER_REMOTE_QUESTIONS,
} from '@voucha/types/entities/post-classifier'
import { POST_CLASSIFIER_SYSTEM_USERNAME } from '@voucha/types/entities/user-constants'
import { runConfigDrivenStatementsInTransaction } from '@vouchington/postgres'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import {
  getPostClassifierSeedState,
  replacePostClassifierThreshold,
  rotatePostClassifierPrompt,
} from '../../../../test-helpers/data-stores/psql/post-classifier/seed.mts'
import {
  reseedPostClassifierFromLuna,
  reseedPostClassifierOverOutdatedBounds,
} from '../../../../test-helpers/data-stores/psql/post-classifier/reseed.mts'
import { getLocalTestUserRawByUsername } from '../../../../test-helpers/data-stores/psql/users.mts'
import { countLocalAgentsForSystemUsername } from '../../../../test-helpers/data-stores/psql/classifiers-seed.mts'
import generateSeedPostClassifierSQL from '../0635-00-03-seed-post-classifier.mts'
import { SEEDED_TOPICS } from '../utils/seeded-topics.mts'
import { acquirePostClassifierSeedTestLock } from '../../../../test-helpers/data-stores/psql/post-classifier/seed-lock.mts'

function expectSeededBounds(
  candidates: readonly { topicSlug: string; lower: number; upper: number }[],
) {
  expect(candidates.map(({ topicSlug, lower, upper }) => [topicSlug, lower, upper])).toEqual(
    POST_CLASSIFIER_REMOTE_QUESTIONS.map(({ topicSlug }) => [
      topicSlug,
      0.25,
      topicSlug === 'vague-post' ? 0.9 : 0.7,
    ]),
  )
}

describe('post classifier config-driven seed (real DB)', () => {
  let releaseSeedLock: (() => Promise<void>) | undefined
  beforeAll(async () => {
    releaseSeedLock = (await acquirePostClassifierSeedTestLock()).release
  })
  afterAll(async () => releaseSeedLock?.())
  it('runs after canonical topic seeding and keeps local AI out of remote candidates', () => {
    expect(SEEDED_TOPICS.map(topic => topic.slug)).toEqual(
      expect.arrayContaining(POST_CLASSIFIER_REMOTE_QUESTIONS.map(question => question.topicSlug)),
    )
    expect(POST_CLASSIFIER_REMOTE_QUESTIONS.map(question => question.topicSlug)).not.toContain(
      'ai-generated',
    )
  })

  it('converges to one system actor, active prompt, and ten independently bounded candidates', async () => {
    const statements = generateSeedPostClassifierSQL()
    await runConfigDrivenStatementsInTransaction(statements, { beginTransaction })
    const first = await getPostClassifierSeedState()
    await runConfigDrivenStatementsInTransaction(statements, { beginTransaction })
    const second = await getPostClassifierSeedState()

    expect(second).toEqual(first)
    expect(second.classifierSlug).toBe(POST_CLASSIFIER_SYSTEM_USERNAME)
    expect(second.modelClass).toBe('gemini/decision')
    expect(second.activePromptIds).toHaveLength(1)
    expect(second.candidates.map(candidate => candidate.topicSlug)).toEqual(
      POST_CLASSIFIER_REMOTE_QUESTIONS.map(question => question.topicSlug),
    )
    expectSeededBounds(second.candidates)
    expect(second.prompt).toContain(POST_CLASSIFIER_POLICY_PROMPT)
    let previousQuestionOffset = -1
    for (const question of POST_CLASSIFIER_REMOTE_QUESTIONS) {
      const offset = second.prompt?.indexOf(`${question.questionId}: ${question.question}`) ?? -1
      expect(offset).toBeGreaterThan(previousQuestionOffset)
      previousQuestionOffset = offset
    }
    expect(
      (await getLocalTestUserRawByUsername(POST_CLASSIFIER_SYSTEM_USERNAME))?.platform_account_kind,
    ).toBe('system')
    expect(await countLocalAgentsForSystemUsername(POST_CLASSIFIER_SYSTEM_USERNAME)).toBe(1)
  })

  it('keeps manual candidate bounds for an unchanged prompt and rotates prompt history', async () => {
    const statements = generateSeedPostClassifierSQL()
    await runConfigDrivenStatementsInTransaction(statements, { beginTransaction })
    const before = await getPostClassifierSeedState()
    const chosen = before.candidates[0]!
    try {
      await replacePostClassifierThreshold(chosen.candidateId, before.activePromptIds[0]!, 0.3, 0.8)
      await runConfigDrivenStatementsInTransaction(statements, { beginTransaction })
      const manual = await getPostClassifierSeedState()
      expect(manual.activePromptIds).toEqual(before.activePromptIds)
      expect(manual.candidates[0]).toMatchObject({ lower: 0.3, upper: 0.8 })
      expect(manual.candidates[0]?.thresholdId).not.toBe(chosen.thresholdId)
      expect(manual.candidates.slice(1)).toEqual(before.candidates.slice(1))

      await rotatePostClassifierPrompt('temporary test prompt')
      await runConfigDrivenStatementsInTransaction(statements, { beginTransaction })
      const restored = await getPostClassifierSeedState()
      expect(restored.activePromptIds).toHaveLength(1)
      expect(restored.activePromptIds[0]).not.toBe(before.activePromptIds[0])
      expect(restored.historicPromptIds).toContain(before.activePromptIds[0])
      expectSeededBounds(restored.candidates)
    } finally {
      await rotatePostClassifierPrompt('temporary cleanup prompt')
      await runConfigDrivenStatementsInTransaction(statements, { beginTransaction })
    }
  })

  it('moves an already seeded Luna classifier and its label bounds to Gemini Decision 2', async () => {
    const { before, after, again } = await reseedPostClassifierFromLuna(
      generateSeedPostClassifierSQL(),
    )

    expect(before.modelClass).toBe('openai/luna')
    expect(before.candidates.every(candidate => candidate.upper === 0.75)).toBe(true)
    expect(after.modelClass).toBe('gemini/decision')
    expect(after.prompt).toBe(before.prompt)
    expect(after.activePromptIds).toHaveLength(1)
    expect(after.activePromptIds).not.toEqual(before.activePromptIds)
    expectSeededBounds(after.candidates)
    expect(again).toEqual(after)
  })

  it('replaces an outdated seeded label bound and keeps a staff bound', async () => {
    const staff = await createTestUser()
    const { seeded, after } = await reseedPostClassifierOverOutdatedBounds(
      generateSeedPostClassifierSQL(),
      { topicSlug: 'vague-post', upper: 0.7 },
      { topicSlug: 'click-bait', upper: 0.8, userId: staff!.id },
    )

    expect(after.activePromptIds).toEqual(seeded.activePromptIds)
    expect(after.candidates.find(row => row.topicSlug === 'vague-post')?.upper).toBe(0.9)
    expect(after.candidates.find(row => row.topicSlug === 'click-bait')?.upper).toBe(0.8)
  })
})
