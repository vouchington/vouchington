import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../../../services/images/index.mts'
import { background } from '@queues/background/queues'
import { getImagePlacementDeliveryKey } from '../../../../../ts-shared/url-signing/index.mts'
import {
  createTestTopic,
  createTestUser,
  getTestImageSurfacePlacements,
  insertTestImage,
  readAllQueueJobs,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { getTestMediaDeliveryRegistryRecordId } from '@voucha/test-helpers/entities/image-surface-placements'
import { withholdTestMediaPlacement } from '@voucha/test-helpers/entities/media-delivery-repair'
import { installTestMediaDeliveryEdge } from '@voucha/test-helpers/media-delivery-edge'
import { updateProfileImageId } from '../../../../services/my/identity.mts'
import {
  createProfileLink,
  deleteProfileLink,
  updateProfileLink,
} from '../../../../services/my/profile-links.mts'
import { createCommunity } from '../../../../services/communities/create.mts'
import { updateCommunity } from '../../../../services/communities/update.mts'
import { getTopicByAny } from '../../../../services/topics/get.mts'
import { updateTopic } from '../../../../services/topics/update.mts'
import { createPost } from '@services/posts'
import { setPostImages } from '../../../../services/posts/images.mts'
import { notificationsHandlers } from '../../workers.mts'

const SYNC_JOB = 'notifications.processSyncMediaDeliveryRegistryImage'
const APPLY_JOB = 'notifications.processApplyMediaDeliveryRegistryRecord'
const RECONCILE_JOB = 'notifications.processReconcileMediaDeliveryRegistry'

function trackBackgroundEnqueues() {
  let pending: readonly Promise<unknown>[] = []
  const origAdd = background.add
  const origAddBulk = background.addBulk
  vi.spyOn(background, 'add').mockImplementation((...args) => {
    const p = Reflect.apply(origAdd, background, args)
    pending = [...pending, p.catch(() => undefined)]
    return p
  })
  vi.spyOn(background, 'addBulk').mockImplementation((...args) => {
    const p = Reflect.apply(origAddBulk, background, args)
    pending = [...pending, p.catch(() => undefined)]
    return p
  })
  return async () => {
    const current = pending
    pending = []
    await Promise.all(current)
  }
}

async function runHandler(jobName: string, data: unknown) {
  const handler = notificationsHandlers.find(entry => entry.job.name === jobName)
  if (!handler) throw new Error(`Missing handler for ${jobName}`)
  await handler.handle({ data } as never)
}

// The queue keeps jobs this test already ran, so each drain runs only the ones added since.
const handledJobIds = new Set<string>()

async function drainImageSyncAndApply(imageIds: string[], recordIds: string[]) {
  const syncJobs = (await readAllQueueJobs(background)).filter(
    job =>
      !handledJobIds.has(job.id) &&
      job.name === SYNC_JOB &&
      imageIds.includes((job.data as { imageId?: string }).imageId ?? ''),
  )
  for (const job of syncJobs) {
    handledJobIds.add(job.id)
    await runHandler(SYNC_JOB, job.data)
  }
  const applyJobs = (await readAllQueueJobs(background)).filter(
    job =>
      !handledJobIds.has(job.id) &&
      job.name === APPLY_JOB &&
      recordIds.includes(
        (job.data as { mediaDeliveryRegistryRecordId?: string }).mediaDeliveryRegistryRecordId ??
          '',
      ),
  )
  for (const job of applyJobs) {
    handledJobIds.add(job.id)
    await runHandler(APPLY_JOB, job.data)
  }
  return { syncJobs, applyJobs }
}

const saveProfileImage = async (userId: string, imageId: string) => {
  await updateProfileImageId(userId, imageId)
  const [p] = await getTestImageSurfacePlacements({ userId })
  const tuple = { placementId: p!.placement_id, revision: p!.placement_revision, imageId }
  return { tuple, recordId: (await getTestMediaDeliveryRegistryRecordId(tuple))! }
}

describe('immediate per-image media delivery registry publish on save', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('publishes two consecutive profile picture saves without the scheduled sweep', async () => {
    const edge = installTestMediaDeliveryEdge()
    const flush = trackBackgroundEnqueues()
    const [user1, user2] = await Promise.all([createTestUser(), createTestUser()])
    const [image1, image2] = await Promise.all([
      insertTestImage(user1.id),
      insertTestImage(user2.id),
    ])
    const [s1, s2] = await Promise.all([
      saveProfileImage(user1.id, image1),
      saveProfileImage(user2.id, image2),
    ])
    await flush()

    const { syncJobs, applyJobs } = await drainImageSyncAndApply(
      [image1, image2],
      [s1.recordId, s2.recordId],
    )
    expect(syncJobs.map(job => (job.data as { imageId: string }).imageId).toSorted()).toEqual(
      [image1, image2].toSorted(),
    )
    expect(applyJobs.length).toBeGreaterThanOrEqual(2)
    expect(edge.records.get(getImagePlacementDeliveryKey(s1.tuple))?.state).toBe('allow')
    expect(edge.records.get(getImagePlacementDeliveryKey(s2.tuple))?.state).toBe('allow')
  })

  it('retires a removed profile picture in the registry without the scheduled sweep', async () => {
    const edge = installTestMediaDeliveryEdge()
    const flush = trackBackgroundEnqueues()
    const user = await createTestUser()
    const imageId = await insertTestImage(user.id)
    const { tuple, recordId } = await saveProfileImage(user.id, imageId)
    await flush()
    const key = getImagePlacementDeliveryKey(tuple)
    await drainImageSyncAndApply([imageId], [recordId])
    expect(edge.records.get(key)?.state).toBe('allow')

    await updateProfileImageId(user.id, null)
    await flush()
    await drainImageSyncAndApply([imageId], [recordId])
    expect(edge.records.get(key)?.state).toBe('withheld')
  })

  it('does not publish a copyright-withheld placement', async () => {
    const edge = installTestMediaDeliveryEdge()
    const flush = trackBackgroundEnqueues()
    const user = await createTestUser()
    const imageId = await insertTestImage(user.id)
    const { tuple, recordId } = await saveProfileImage(user.id, imageId)
    await flush()
    await withholdTestMediaPlacement(tuple.placementId)

    await drainImageSyncAndApply([imageId], [recordId])
    expect(edge.records.get(getImagePlacementDeliveryKey(tuple))?.state).not.toBe('allow')
  })

  it('enqueues per-image sync jobs (not the site-wide sweep) on all save surfaces', async () => {
    const flush = trackBackgroundEnqueues()
    const user = await createTestUser({ extraRoles: ['administrator'] })
    const imgs = await Promise.all(Array.from({ length: 7 }, () => insertTestImage(user.id)))
    const [linkImg1, linkImg2, commImg1, commImg2, topicImg, postImg1, postImg2] = imgs as string[]
    const reconcileSpy = vi.spyOn(background, 'add')
    const link = await createProfileLink(user.id, {
      link_type: 'github',
      handle: `h-${crypto.randomUUID().slice(0, 8)}`,
      image_id: linkImg1,
    })
    await updateProfileLink(user.id, link.id, { image_id: linkImg2 })
    await deleteProfileLink(user.id, link.id)
    const comm = await createCommunity(user.id, WEB_PROVENANCE, {
      name: `Test Comm ${crypto.randomUUID().slice(0, 8)}`,
      profile_image_id: commImg1,
    })
    await updateCommunity(user, comm.id, { profile_image_id: commImg2 })
    const stub = await createTestTopic({ name: `topic-${crypto.randomUUID().slice(0, 8)}` })
    const topic = (await getTopicByAny(stub.id))!
    const updatedTopic = (await updateTopic(user, topic, { logo_image_id: topicImg }))!
    await updateTopic(user, updatedTopic, { logo_image_id: null })
    const post = await createPost(user, WEB_PROVENANCE, {
      title: `Post ${crypto.randomUUID().slice(0, 8)}`,
      markdown: 'Body',
      post_type: 'discussion',
      images: [{ image_id: postImg1!, order_index: 0, caption: '' }],
    })
    await setPostImages(
      user,
      post,
      [{ image_id: postImg2!, order_index: 0, caption: '' }],
      [{ image_id: postImg1!, order_index: 0, caption: '' }],
    )
    await flush()
    const synced = new Set(
      (await readAllQueueJobs(background))
        .filter(job => job.name === SYNC_JOB)
        .map(job => (job.data as { imageId: string }).imageId),
    )
    for (const id of [linkImg1, linkImg2, commImg1, commImg2, topicImg, postImg1, postImg2]) {
      expect(synced.has(id!)).toBe(true)
    }
    expect(reconcileSpy.mock.calls.filter(([name]) => name === RECONCILE_JOB)).toHaveLength(0)
  })
})
