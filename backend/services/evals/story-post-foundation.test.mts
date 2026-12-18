import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { insertTestPost } from '../../test-helpers/entities/posts.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { requestEvalRun } from './admission.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { getEvalCaseForRun } from './case-reads.mts'
import { moderatorEvalsConfig } from './moderator-evals-config.mts'
import { insertTestCommunityMember } from '../../test-helpers/entities/communities.mts'
import { evalConfig } from './config.mts'
import { claimEvalJob } from './job-store.mts'

describe('story_post eval foundation', () => {
  it('validates set scope, freezes custom/post/story cases, and resolves pinned judge prompts', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        global_enabled: true,
      }),
    )
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { classifierId, promptVersionId, rssFeedItemId, storyId, communityId } =
      await createClassifierFixture()
    await insertTestCommunityMember({ communityId, userId: admin.id, role: 'moderator' })
    const evalSetId = await createEvalSet(admin.id, {
      classifierId,
      communityId: null,
      graderKind: 'story_post',
    })
    const classifierSetId = await createEvalSet(admin.id, {
      classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
      await removeEvalSet(classifierSetId)
    })

    await expect(
      createEvalSet(admin.id, { classifierId, communityId, graderKind: 'story_post' }),
    ).rejects.toMatchObject({ status: 400 })

    const customId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Custom Story', publishedAt: '2026-10-01T12:00:00Z' },
      expectedLabels: [],
      candidates: [{ key: 'article_1', title: 'Headline', body: 'Article summary' }],
      priority: 'high',
      required: true,
    })
    const customLoaded = await getEvalCaseForRun(evalSetId, customId, 'platform')
    expect(customLoaded.input_snapshot.body).toBe('2026-10-01T12:00:00Z')
    expect(customLoaded.candidate_snapshot).toEqual([
      { key: 'article_1', title: 'Headline', body: 'Article summary' },
    ])
    const undatedId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Custom Undated' },
      expectedLabels: [],
      candidates: [{ key: 'article_1', title: 'Headline', body: 'Article summary' }],
      priority: 'low',
      required: false,
    })
    expect((await getEvalCaseForRun(evalSetId, undatedId, 'platform')).input_snapshot.body).toBe('')

    const storyPostId = await insertTestPost({
      createdById: admin.id,
      slug: `story-post-${randomUUID()}`,
      title: 'Story Post',
      markdown: '',
      postType: 'story',
    })
    const capture = async () => ({
      title: 'Captured Story Title',
      publishedAt: '2026-10-02T00:00:00Z',
      articles: [{ key: 'src_1', title: 'Source Headline', body: 'Source summary body' }],
    })
    const postCaseId = await addEvalCase(
      admin.id,
      {
        evalSetId,
        source: { kind: 'post', id: storyPostId },
        expectedLabels: [],
        priority: 'medium',
        required: false,
      },
      async () => {},
      undefined,
      capture,
    )
    const storyCaseId = await addEvalCase(
      admin.id,
      {
        evalSetId,
        source: { kind: 'story', id: storyId },
        expectedLabels: [],
        priority: 'low',
        required: false,
      },
      async () => {},
      undefined,
      capture,
    )
    expect((await getEvalCaseForRun(evalSetId, postCaseId, 'platform')).candidate_snapshot).toEqual(
      [{ key: 'src_1', title: 'Source Headline', body: 'Source summary body' }],
    )
    expect((await getEvalCaseForRun(evalSetId, storyCaseId, 'platform')).input_snapshot.title).toBe(
      'Captured Story Title',
    )

    for (const bad of [
      {
        source: { kind: 'rss' as const, id: rssFeedItemId },
        expectedLabels: [],
        candidates: [{ key: 'a', title: 'T', body: 'B' }],
      },
      {
        source: { kind: 'custom' as const, title: 'S' },
        expectedLabels: ['unexpected'],
        candidates: [{ key: 'a', title: 'T', body: 'B' }],
      },
      {
        source: { kind: 'custom' as const, title: 'S', body: 'plain text' } as never,
        expectedLabels: [],
        candidates: [{ key: 'a', title: 'T', body: 'B' }],
      },
      {
        source: { kind: 'custom' as const, title: 'S', publishedAt: 'not-a-date' },
        expectedLabels: [],
        candidates: [{ key: 'a', title: 'T', body: 'B' }],
      },
      {
        source: { kind: 'post' as const, id: storyPostId },
        expectedLabels: [],
        candidates: [{ key: 'a', title: 'T', body: 'B' }],
      },
      {
        source: { kind: 'post' as const, id: storyPostId },
        expectedLabels: [],
      },
      {
        source: { kind: 'custom' as const, title: 'S' },
        expectedLabels: [],
        candidates: [],
      },
      {
        source: { kind: 'custom' as const, title: 'S' },
        expectedLabels: [],
        candidates: [
          { key: 'dup', title: 'One', body: 'A' },
          { key: 'dup', title: 'Two', body: 'B' },
        ],
      },
      {
        source: { kind: 'custom' as const, title: 'S' },
        expectedLabels: [],
        candidates: [{ key: 'bad key!', title: 'One', body: 'A' }],
      },
    ]) {
      await expect(
        addEvalCase(admin.id, {
          evalSetId,
          priority: 'medium',
          required: false,
          ...bad,
        }),
      ).rejects.toMatchObject({ status: 400 })
    }

    const noopEnqueue = async () => {}
    const defaultJobId = await requestEvalRun(
      admin.id,
      { evalSetId, promptVersionIds: [promptVersionId], pilotCaseId: customId },
      noopEnqueue,
    )
    const claimed = (await claimEvalJob(defaultJobId))!
    expect(claimed.progress.judge).toMatchObject({
      provider: 'openai',
      model: 'gpt-6-luna',
    })
    expect(claimed.progress.judgeCostMicrounits).toBe(0)

    const explicitJobId = await requestEvalRun(
      admin.id,
      {
        evalSetId,
        promptVersionIds: [promptVersionId],
        pilotCaseId: customId,
        judgePromptVersionId: claimed.progress.judge!.prompt_version_id,
      },
      noopEnqueue,
    )
    expect((await claimEvalJob(explicitJobId))!.progress.judge!.prompt_version_id).toBe(
      claimed.progress.judge!.prompt_version_id,
    )

    await expect(
      requestEvalRun(
        admin.id,
        {
          evalSetId,
          promptVersionIds: [promptVersionId],
          pilotCaseId: customId,
          byoKeyId: randomUUID(),
        },
        noopEnqueue,
      ),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      requestEvalRun(
        admin.id,
        {
          evalSetId,
          promptVersionIds: [promptVersionId],
          pilotCaseId: customId,
          judgePromptVersionId: promptVersionId,
        },
        noopEnqueue,
      ),
    ).rejects.toMatchObject({ status: 400 })

    const clsCaseId = await addEvalCase(admin.id, {
      evalSetId: classifierSetId,
      source: { kind: 'custom', title: 'T', body: 'B' },
      expectedLabels: ['topic'],
      priority: 'high',
      required: true,
    })
    await expect(
      requestEvalRun(
        admin.id,
        {
          evalSetId: classifierSetId,
          promptVersionIds: [promptVersionId],
          pilotCaseId: clsCaseId,
          judgePromptVersionId: claimed.progress.judge!.prompt_version_id,
        },
        noopEnqueue,
      ),
    ).rejects.toMatchObject({ status: 400 })
  })
})
