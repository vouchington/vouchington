import { randomUUID } from 'node:crypto'
import {
  createEvalSet,
  getEvalCaseForRun,
  listEvalCases,
  updateEvalCaseExpectedLabels,
} from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { insertTestStory, setTestItemStoryId } from '@voucha/test-helpers'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/story-clustering-fixture'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { describe, expect, it, onTestFinished } from 'vitest'
import { addEvalCaseWithStoryCandidates } from './index.mts'

describe('story choice eval case capture and edits (real PG)', () => {
  it('freezes candidates, defaults expected label from story membership, allows edits, and enforces validation', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        admin_enabled: true,
        moderator_enabled: true,
      }),
    )
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId, communityId } = await createClassifierFixture()
    const evalSetId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })

    const { unit, at } = makeStoryClusteringVectors()
    const feed = await createTestRssFeed({})
    const story = await insertTestStory()
    const coMember = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: at(0.9),
      title: 'Co-member article',
    })
    await setTestItemStoryId(coMember.itemId, story.id)
    const clustered = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: unit,
      title: 'Clustered incoming article',
    })
    await setTestItemStoryId(clustered.itemId, story.id)

    const caseId = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: clustered.itemId },
      priority: 'medium',
      required: false,
    })

    // Adding a closer standalone item afterward does not alter the frozen slate.
    const laterCloser = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: at(0.99),
      title: 'Later closer article',
    })
    const {
      results: [stored],
    } = await listEvalCases(admin.id, evalSetId)
    expect(stored!.id).toBe(caseId)
    expect(stored!.expected_labels).toEqual([`story:${story.id}`])
    expect(stored!.candidate_snapshot.map(c => c.key)).toEqual([`story:${story.id}`])
    expect(stored!.candidate_snapshot[0]?.title).toBe('Co-member article')
    expect(JSON.stringify(stored)).not.toContain(laterCloser.itemId)

    // Admin can override at creation or edit expected_labels afterward, and invalid edits fail.
    await updateEvalCaseExpectedLabels(admin.id, evalSetId, caseId, ['none'])
    expect((await getEvalCaseForRun(evalSetId, caseId, 'platform')).expected_labels).toEqual([
      'none',
    ])
    await expect(
      updateEvalCaseExpectedLabels(admin.id, evalSetId, caseId, ['story:unknown']),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      updateEvalCaseExpectedLabels(admin.id, evalSetId, caseId, []),
    ).rejects.toMatchObject({ status: 400 })

    const overridden = await addEvalCaseWithStoryCandidates(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: clustered.itemId },
      expectedLabels: ['none'],
      priority: 'low',
      required: false,
    })
    expect((await getEvalCaseForRun(evalSetId, overridden, 'platform')).expected_labels).toEqual([
      'none',
    ])

    // Validation rejections: community set, post source, manual candidates on RSS, 0 neighbors.
    await expect(
      createEvalSet(admin.id, {
        classifierId: storyClassifierId,
        communityId,
        graderKind: 'story_choice',
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      addEvalCaseWithStoryCandidates(admin.id, {
        evalSetId,
        source: { kind: 'post', id: randomUUID() },
        expectedLabels: ['none'],
        priority: 'low',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      addEvalCaseWithStoryCandidates(admin.id, {
        evalSetId,
        source: { kind: 'rss', id: clustered.itemId },
        candidates: [{ key: 'story:x', title: 'Manual', body: '' }],
        priority: 'low',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })

    const isolated = await createStoryClusteringItem({
      feedId: feed.id,
      embedding: makeStoryClusteringVectors().unit,
      title: 'Isolated item',
    })
    await expect(
      addEvalCaseWithStoryCandidates(admin.id, {
        evalSetId,
        source: { kind: 'rss', id: isolated.itemId },
        priority: 'low',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })
  })
})
