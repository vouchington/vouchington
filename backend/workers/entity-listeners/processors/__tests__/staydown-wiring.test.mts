import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as entityEnqueues from '@queues/entity-listeners/enqueues'
import * as moderationEnqueues from '@queues/openai-moderation/enqueues'
import * as contentAnalysisEnqueues from '@queues/content-analysis/enqueues'
import * as embeddingsEnqueues from '@queues/gemini-embeddings/enqueues'
import * as postMentionsEnqueues from '@queues/post-mentions/enqueues'
import * as classifierRunEnqueues from '@queues/ai-agents/enqueues/classifier-run'
import * as rssEnqueues from '@queues/rss-feed-maintenance/enqueues/item-categories'
import * as psqlEnqueues from '@queues/psql/enqueues'
import * as notificationsEnqueues from '@queues/notifications/enqueues'
import { createCommunity } from '@services/communities/create'
import { updateCommunity } from '@services/communities/update'
import { createProfileLink, updateProfileLink } from '../../../../services/my/profile-links.mts'
import {
  WEB_PROVENANCE,
  createTestTopic,
  createTestUser,
  insertTestPost,
  insertTestPostImage,
  setTestUserProfileImage,
} from '@voucha/test-helpers'
import {
  insertTestImageForStaydownSha256,
  readCopyrightStaydownMatches,
  readImageSha256ForStaydownTest,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { setTestTopicSurfaceImages } from '@voucha/test-helpers/entities/media-surface-writes'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'
import { processImageCreated } from '../images.mts'
import { processPostCreated, processPostUpdated } from '../posts.mts'
import { processUserUpdated } from '../users.mts'
import { processTopicUpdated } from '../topics.mts'

describe('staydown exact-copy processor wiring', () => {
  beforeEach(() => {
    vi.spyOn(moderationEnqueues, 'enqueueCreateImageModeration').mockResolvedValue(
      undefined as never,
    )
    vi.spyOn(contentAnalysisEnqueues, 'enqueueLanguageDetection').mockResolvedValue(
      undefined as never,
    )
    vi.spyOn(embeddingsEnqueues, 'enqueueCreatePostEmbedding').mockResolvedValue(undefined as never)
    vi.spyOn(embeddingsEnqueues, 'enqueueCreateTopicEmbedding').mockResolvedValue(
      undefined as never,
    )
    vi.spyOn(postMentionsEnqueues, 'enqueuePostMentions').mockResolvedValue(undefined as never)
    vi.spyOn(classifierRunEnqueues, 'enqueueClassifierRunDispatcher').mockResolvedValue(
      undefined as never,
    )
    vi.spyOn(rssEnqueues, 'enqueueBackfillCategoriesForTopicAliases').mockResolvedValue(
      undefined as never,
    )
    vi.spyOn(rssEnqueues, 'enqueueBackfillRssFeedCategoriesForTopicAlias').mockResolvedValue(
      undefined as never,
    )
    vi.spyOn(psqlEnqueues, 'enqueueRefreshTopHashtags').mockResolvedValue(undefined as never)
    vi.spyOn(notificationsEnqueues, 'enqueueReconcileMediaDeliveryRegistry').mockResolvedValue(
      undefined as never,
    )
    vi.spyOn(notificationsEnqueues, 'enqueueSyncMediaDeliveryRegistryImages').mockResolvedValue(
      undefined as never,
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('processImageCreated alerts for another uploader copy and skips self-replay on confirmed image', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const confirmedId = staydownCase.imageIds[0]!
    const sha = await readImageSha256ForStaydownTest(confirmedId)
    const uploader = await createTestUser()
    const copyId = await insertTestImageForStaydownSha256(uploader.id, sha)

    await processImageCreated({ id: confirmedId })
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([])

    await processImageCreated({ id: copyId })
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({
        image_id: copyId,
        uploaded_by_id: uploader.id,
        match_kind: 'exact',
      }),
    ])
  })

  it('processPostCreated and processPostUpdated alert when the confirmed image is reused in another post', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const owner = await createTestUser()
    const postId = await insertTestPost({
      title: `Wiring post ${crypto.randomUUID()}`,
      slug: `wiring-post-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'Reuses confirmed image.',
    })
    await insertTestPostImage({ postId, imageId: staydownCase.imageIds[0]! })

    await processPostCreated({ id: postId })
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toHaveLength(1)

    const staydownCase2 = await createRestrictedStaydownCase()
    const postId2 = await insertTestPost({
      title: `Wiring post 2 ${crypto.randomUUID()}`,
      slug: `wiring-post-2-${crypto.randomUUID()}`,
      createdById: owner.id,
      markdown: 'Reuses second confirmed image on update.',
    })
    await insertTestPostImage({ postId: postId2, imageId: staydownCase2.imageIds[0]! })

    await processPostUpdated({ id: postId2, contentChanged: false })
    expect(await readCopyrightStaydownMatches(staydownCase2.noticeId)).toHaveLength(1)
  })

  it('processUserUpdated and processTopicUpdated alert on matching profile and topic images', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const [user, topicOwner] = await Promise.all([createTestUser(), createTestUser()])
    const userCopy = await insertTestImageForStaydownSha256(user.id, sha)
    const topicCopy = await insertTestImageForStaydownSha256(topicOwner.id, sha)
    const topic = await createTestTopic({ name: `wiring-topic-${crypto.randomUUID()}` })

    await setTestUserProfileImage(user.id, userCopy)
    await setTestTopicSurfaceImages(topic.id, { logoImageId: topicCopy })

    await processUserUpdated({ id: user.id })
    await processTopicUpdated({ id: topic.id })

    const matches = await readCopyrightStaydownMatches(staydownCase.noticeId)
    expect(matches.map(m => m.image_id).toSorted()).toEqual([userCopy, topicCopy].toSorted())
  })

  it('enqueues enqueueOnImageCreated only when community or profile-link images change', async () => {
    const enqueueSpy = vi
      .spyOn(entityEnqueues, 'enqueueOnImageCreated')
      .mockResolvedValue(undefined as never)
    const [owner, bannerOwner, linkOwner] = await Promise.all([
      createTestUser({ extraRoles: ['administrator'] }),
      createTestUser(),
      createTestUser(),
    ])
    const staydownCase = await createRestrictedStaydownCase()
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const [profileImg, bannerImg, linkImg] = await Promise.all([
      insertTestImageForStaydownSha256(owner.id, sha),
      insertTestImageForStaydownSha256(bannerOwner.id, sha),
      insertTestImageForStaydownSha256(linkOwner.id, sha),
    ])

    const community = await createCommunity(owner.id, WEB_PROVENANCE, {
      name: `Wiring Community ${crypto.randomUUID().slice(0, 8)}`,
      profile_image_id: profileImg,
    })
    expect(enqueueSpy).toHaveBeenCalledWith(profileImg)
    enqueueSpy.mockClear()

    // Same profile image: must not re-enqueue.
    await updateCommunity(owner, community.id, { profile_image_id: profileImg })
    expect(enqueueSpy).not.toHaveBeenCalled()

    // New banner image: must enqueue only the banner image.
    await updateCommunity(owner, community.id, { banner_image_id: bannerImg })
    expect(enqueueSpy).toHaveBeenCalledWith(bannerImg)
    enqueueSpy.mockClear()

    const link = await createProfileLink(owner.id, {
      link_type: 'url',
      url: 'https://example.com',
      image_id: linkImg,
    })
    expect(enqueueSpy).toHaveBeenCalledWith(linkImg)
    enqueueSpy.mockClear()

    // Unchanged image on update: must not re-enqueue.
    await updateProfileLink(owner.id, link.id, { image_id: linkImg })
    expect(enqueueSpy).not.toHaveBeenCalled()

    // Running the listener records the alert for the community image.
    await processImageCreated({ id: profileImg })
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({ image_id: profileImg, uploaded_by_id: owner.id }),
    ])
  })
})
