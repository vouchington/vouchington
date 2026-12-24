import { randomUUID } from 'node:crypto'
import { buildAutotaggerBindings } from '@agents/autotagger/classifier-run-bindings'
import {
  buildPostClassifierState,
  buildRssFeedItemClassifierState,
} from '@agents/autotagger/content'
import { toClassifierQuestions } from '@agents/classifiers/bindings'
import { addEvalCase } from '@services/evals'
import { getEvalCaseForRun } from '@services/evals/case-reads'
import { evalConfig } from '@services/evals/config'
import { createEvalSet } from '@services/evals/sets'
import { getRssFeedItemById } from '@services/rss-feed-items/get'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestExperienceDetails } from '@voucha/test-helpers/entities/experiences'
import { insertTestImage, insertTestPostImage } from '@voucha/test-helpers/entities/images'
import { allowTestPostImageDelivery } from '@voucha/test-helpers/entities/post-images'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { insertTestRssFeedItem } from '@voucha/test-helpers/entities/rss-feed-items'
import { createTestUrlWithHostname } from '@voucha/test-helpers/entities/urls'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import { TAGGING_CLASSIFIER_SLUG } from '@voucha/types/entities/tagging-classifier'
import { describe, expect, it, onTestFinished } from 'vitest'
import { buildCommunityModerationBindings } from '../../agents/community-moderation/classifier-run-bindings.mts'
import { buildCommunityModerationState } from '../../agents/community-moderation/classifier-run-state.mts'
import { getPostByAny } from '../posts/get.mts'
import { prepareEvalDecision } from './decisions.mts'

async function createParitySet(classifierSlug: string) {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const evalSetId = await createEvalSet(admin, {
    classifierSlug,
    communityId: null,
    graderKind: 'classifier',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
  })
  return { admin, evalSetId }
}

async function addVisibleImage(
  userId: string,
  postId: string,
  orderIndex: number,
  caption?: string,
) {
  const imageId = await insertTestImage(userId)
  await insertTestPostImage({ postId, imageId, orderIndex, caption })
  await allowTestPostImageDelivery({ postId, imageId })
}

const taggingPrompt = 'Does the content discuss {{candidate}}?'
const topics = [
  { topicId: randomUUID(), name: 'Travel rewards' },
  { topicId: randomUUID(), name: 'Cash back' },
]
const taggingCandidates = topics.map(({ topicId, name }) => ({
  key: topicId,
  title: name,
  body: 'Candidate description is separate from the topic name.',
}))
const grading = { expectedLabels: [], priority: 'high', required: true } as const

describe('frozen classifier input parity', () => {
  it('matches the production autotagger state and questions for a post', async () => {
    const { admin, evalSetId } = await createParitySet(TAGGING_CLASSIFIER_SLUG)
    const postId = await insertTestPost({
      createdById: admin.id,
      slug: `eval-${randomUUID()}`,
      title: 'My travel rewards',
      markdown: 'Compare **travel cards** and their benefits.',
    })
    const caseId = await addEvalCase(admin, {
      ...grading,
      evalSetId,
      source: { kind: 'post', id: postId },
      candidates: taggingCandidates,
    })

    const frozen = await getEvalCaseForRun(evalSetId, caseId, 'platform')
    const post = (await getPostByAny(postId, { readOnly: false }))!
    expect(await prepareEvalDecision(taggingPrompt, frozen)).toEqual({
      state: await buildPostClassifierState(post),
      questions: toClassifierQuestions(await buildAutotaggerBindings(taggingPrompt, topics)),
    })
  })

  it('matches the production autotagger state and questions for an RSS item', async () => {
    const { admin, evalSetId } = await createParitySet(TAGGING_CLASSIFIER_SLUG)
    const feed = await createTestRssFeed({ title: 'Travel news' })
    const description = '<p>Compare <strong>travel</strong> rewards.</p>'
    const itemId = await insertTestRssFeedItem({
      rssFeedId: feed.id,
      urlId: await createTestUrlWithHostname(),
      guid: randomUUID(),
      contentSha256: Buffer.alloc(32),
      itemData: {
        title: 'Travel rewards comparison',
        media_type: 'video',
        'content:encoded': '<script>Article script</script>',
        content: '<p>&nbsp;</p>',
        description,
        summary: 'Unused summary.',
      },
    })
    const caseId = await addEvalCase(admin, {
      ...grading,
      evalSetId,
      source: { kind: 'rss', id: itemId },
      candidates: taggingCandidates,
    })

    const frozen = await getEvalCaseForRun(evalSetId, caseId, 'platform')
    expect(frozen.input_snapshot).toEqual({
      title: 'Travel rewards comparison',
      body: description,
      rss_media_type: 'video',
    })
    const item = (await getRssFeedItemById(itemId, { readOnly: false }))!
    expect(await prepareEvalDecision(taggingPrompt, frozen)).toEqual({
      state: await buildRssFeedItemClassifierState(item),
      questions: toClassifierQuestions(await buildAutotaggerBindings(taggingPrompt, topics)),
    })
  })

  it.each([
    {
      template: 'bank_account',
      details: { bonus_requirements: 'Make two deposits.' },
      experienceText: 'Make two deposits.',
    },
    {
      template: null,
      details: { outcome_text: 'Bonus arrived the next month.' },
      experienceText: 'Bonus arrived the next month.',
    },
  ])(
    'matches community moderation for an experience with $experienceText',
    async ({ template, details, experienceText }) => {
      const { admin, evalSetId } = await createParitySet(COMMUNITY_MODERATION_CLASSIFIER_SLUG)
      const postId = await insertTestPost({
        createdById: admin.id,
        slug: `eval-${randomUUID()}`,
        title: 'My bank bonus',
        markdown: 'My experience with the offer.',
        postType: 'experience',
      })
      await insertTestExperienceDetails(postId, template, details)
      await addVisibleImage(admin.id, postId, 1, '\t\n\u00a0\u2003Offer terms\u2028\ufeff\r')
      await addVisibleImage(admin.id, postId, 0)
      await addVisibleImage(admin.id, postId, 2, '\n\t\u3000')
      const prompt = 'Does this post violate the rule? {{candidate}}'
      const rules = [
        { id: randomUUID(), text: 'Do not post private account numbers.' },
        { id: randomUUID(), text: 'Do not advertise referral codes.' },
      ]
      const caseId = await addEvalCase(admin, {
        ...grading,
        evalSetId,
        source: { kind: 'post', id: postId },
        candidates: rules.map(({ id, text }) => ({
          key: id,
          title: 'Rule heading',
          body: text,
        })),
      })

      const frozen = await getEvalCaseForRun(evalSetId, caseId, 'platform')
      expect(frozen.input_snapshot).toEqual({
        title: 'My bank bonus',
        body: 'My experience with the offer.',
        moderation_texts: [experienceText, 'Image 2 caption: Offer terms'],
      })
      const post = (await getPostByAny(postId, { readOnly: false }))!
      expect(await prepareEvalDecision(prompt, frozen, true)).toEqual({
        state: await buildCommunityModerationState(post),
        questions: toClassifierQuestions(
          await buildCommunityModerationBindings(
            prompt,
            rules.map(rule => ({ ...rule, question: 'breaks' as const })),
          ),
        ),
      })
    },
  )
})
