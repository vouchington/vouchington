import { describe, expect, it } from 'vitest'
import {
  createTestTopic,
  createTestUser,
  getTestPostImagePlacement,
  insertTestPost,
  insertTestPostImage,
  setTestUserProfileImage,
} from '@voucha/test-helpers'
import {
  insertCopyrightNoticeTargetForTest,
  insertTestImageForStaydownSha256,
  readCopyrightStaydownEntries,
  readCopyrightStaydownMatches,
  readImageSha256ForStaydownTest,
  setCopyrightStaydownMatchesPerceptualForTest,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { setTestTopicSurfaceImages } from '@voucha/test-helpers/entities/media-surface-writes'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'
import {
  recordCopyrightStaydownExactMatchesForPost,
  recordCopyrightStaydownExactMatchesForSurfaceOwner,
} from './staydown-matches.mts'
import { backfillCopyrightStaydownExactMatchesPage } from './staydown-backfill.mts'

describe('staydown exact matches from placements', () => {
  it('alerts when the confirmed image is attached to a new post after confirmation', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const owner = await createTestUser()
    const postId = await insertTestPost({
      title: `Post reuse ${crypto.randomUUID()}`,
      slug: `post-reuse-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'Reuses confirmed image without re-upload.',
    })
    await insertTestPostImage({ postId, imageId: staydownCase.imageIds[0]! })

    await expect(recordCopyrightStaydownExactMatchesForPost(postId)).resolves.toBe(1)
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({
        image_id: staydownCase.imageIds[0]!,
        match_kind: 'exact',
      }),
    ])

    await setCopyrightStaydownMatchesPerceptualForTest(staydownCase.imageIds[0]!)
    await expect(recordCopyrightStaydownExactMatchesForPost(postId)).resolves.toBe(1)
    await expect(recordCopyrightStaydownExactMatchesForPost(postId)).resolves.toBe(0)
  })

  it('alerts when a matching image is placed on a user profile or topic surface', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const [user, topicOwner] = await Promise.all([createTestUser(), createTestUser()])
    const userCopy = await insertTestImageForStaydownSha256(user.id, sha)
    const topicCopy = await insertTestImageForStaydownSha256(topicOwner.id, sha)
    const topic = await createTestTopic({ name: `staydown-topic-${crypto.randomUUID()}` })

    await setTestUserProfileImage(user.id, userCopy)
    await setTestTopicSurfaceImages(topic.id, { logoImageId: topicCopy })

    await expect(
      recordCopyrightStaydownExactMatchesForSurfaceOwner({ surface: 'user', ownerId: user.id }),
    ).resolves.toBe(1)
    await expect(
      recordCopyrightStaydownExactMatchesForSurfaceOwner({ surface: 'topic', ownerId: topic.id }),
    ).resolves.toBe(1)

    const matches = await readCopyrightStaydownMatches(staydownCase.noticeId)
    expect(matches.map(m => m.image_id).toSorted()).toEqual([userCopy, topicCopy].toSorted())

    const owner = { surface: 'user', ownerId: user.id } as const
    await setCopyrightStaydownMatchesPerceptualForTest(userCopy)
    await expect(recordCopyrightStaydownExactMatchesForSurfaceOwner(owner)).resolves.toBe(1)
    await expect(recordCopyrightStaydownExactMatchesForSurfaceOwner(owner)).resolves.toBe(0)
  })

  it('does not self-alert when a case targets a second post placement of the same image', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    const owner = await createTestUser()
    const secondPost = await insertTestPost({
      title: `Second target ${crypto.randomUUID()}`,
      slug: `second-target-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'Second placement of the same image.',
    })
    await insertTestPostImage({ postId: secondPost, imageId: staydownCase.imageIds[0]! })
    const placement = await getTestPostImagePlacement(secondPost, staydownCase.imageIds[0]!)
    expect(placement).toBeTruthy()

    await insertCopyrightNoticeTargetForTest({
      noticeId: staydownCase.noticeId,
      placementId: placement!.placement_id,
      placementRevision: placement!.placement_revision,
    })

    await backfillCopyrightStaydownExactMatchesPage(entry!.id, 20)
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([])
  })
})
