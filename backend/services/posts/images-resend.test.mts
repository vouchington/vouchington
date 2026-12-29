import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setPostClearanceStatus } from '@services/post-clearance'
import { getPostByAny } from '@services/posts/get'
import { interceptNextEntityListenerAdd } from '../../test-helpers/entity-listener-add-failure.mts'
import type { Post } from '@services/posts/types'
import {
  countPostImageRevisions,
  createTestUser,
  getPostClearanceChanges,
  getTestPostClearanceState,
  insertTestImage,
  insertTestPost,
  setPostLLMModerationContentSha256,
} from '@voucha/test-helpers'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { background } from '@queues/background/queues'
import { retireTestPostImagePlacements } from '@voucha/test-helpers/post-image-retire'
import { getPostImages, setPostImages, type PostImageInput } from './images.mts'

/** An approved post whose two images were saved through the service. */
async function approvedImagePost() {
  const creator = await createTestUser()
  const suffix = randomUUID()
  const postId = await insertTestPost({
    title: `Image resend ${suffix}`,
    slug: `image-resend-${suffix}`,
    createdById: creator.id,
    markdown: 'Approved post whose images are sent again',
    clearanceStatus: 'pending',
  })
  const [first, second, other] = await Promise.all([
    insertTestImage(creator.id),
    insertTestImage(creator.id),
    insertTestImage(creator.id),
  ])
  const post = (await getPostByAny(postId, { readOnly: false })) as Post
  const images: PostImageInput[] = [
    { image_id: first, order_index: 0, caption: 'Front' },
    { image_id: second, order_index: 1 },
  ]
  const saved = await setPostImages(creator, post, images, [])
  await setPostClearanceStatus(postId, 'approved', creator.id)
  return { creator, post, images, saved, other }
}

async function countListenerJobs(postId: string): Promise<number> {
  const jobs = await readAllQueueJobs(background)
  return jobs.filter(job => (job.data as { id?: string }).id === postId).length
}

describe('setPostImages with the images already saved', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps the approval and writes nothing, but still asks the listener to settle the post', async () => {
    const { creator, post, images, saved } = await approvedImagePost()
    const [clearance, changes, revisions, jobs] = await Promise.all([
      getTestPostClearanceState(post.id),
      getPostClearanceChanges(post.id),
      countPostImageRevisions(post.id),
      countListenerJobs(post.id),
    ])

    const resent = await setPostImages(
      creator,
      post,
      [images[1]!, { ...images[0]!, caption: '  Front ' }],
      images,
    )

    expect(resent).toEqual(saved)
    await expect(getTestPostClearanceState(post.id)).resolves.toEqual(clearance)
    await expect(getPostClearanceChanges(post.id)).resolves.toEqual(changes)
    await expect(countPostImageRevisions(post.id)).resolves.toBe(revisions)
    await expect(countListenerJobs(post.id)).resolves.toBe(jobs + 1)
  })

  type Fixture = Awaited<ReturnType<typeof approvedImagePost>>
  it.each<[string, (fixture: Fixture) => PostImageInput[]]>([
    ['one is replaced', ({ images, other }) => [images[0]!, { image_id: other, order_index: 1 }]],
    ['one is added', ({ images, other }) => [...images, { image_id: other, order_index: 2 }]],
    ['one is removed', ({ images }) => [images[0]!]],
    ['all are removed', () => []],
    [
      'their order changes',
      ({ images }) => [
        { ...images[0]!, order_index: 1 },
        { ...images[1]!, order_index: 0 },
      ],
    ],
    ['a caption changes', ({ images }) => [{ ...images[0]!, caption: 'Back' }, images[1]!]],
    ['a caption is cleared', ({ images }) => [{ ...images[0]!, caption: '' }, images[1]!]],
    ['a caption is added', ({ images }) => [images[0]!, { ...images[1]!, caption: 'Back' }]],
  ])('resets clearance when %s', async (_label, change) => {
    const fixture = await approvedImagePost()

    await setPostImages(fixture.creator, fixture.post, change(fixture), fixture.images)

    await expect(getTestPostClearanceState(fixture.post.id)).resolves.toMatchObject({
      approved_at: null,
    })
  })

  it('resets clearance when the stored digest is not for these images', async () => {
    const { creator, post, images } = await approvedImagePost()
    await setPostLLMModerationContentSha256(post.id, Buffer.alloc(32, 9))

    await setPostImages(creator, post, images, images)

    await expect(getTestPostClearanceState(post.id)).resolves.toMatchObject({ approved_at: null })
  })

  it('resets clearance when a saved image is no longer placed', async () => {
    const { creator, post, images } = await approvedImagePost()
    await retireTestPostImagePlacements(post.id)

    await setPostImages(creator, post, images, images)

    await expect(getTestPostClearanceState(post.id)).resolves.toMatchObject({ approved_at: null })
  })

  it('keeps a resend that succeeded while the replacement it repeats was failing', async () => {
    const { creator, post, images, other } = await approvedImagePost()
    const replacement = [images[0]!, { image_id: other, order_index: 1 }]
    const enqueueError = new Error('enqueue failed')
    interceptNextEntityListenerAdd(async () => {
      await setPostImages(creator, post, replacement, replacement)
      throw enqueueError
    })

    await expect(setPostImages(creator, post, replacement, images)).rejects.toThrow(enqueueError)

    await expect(getPostImages(post.id)).resolves.toMatchObject([
      { image_id: replacement[0]!.image_id },
      { image_id: other },
    ])
    await expect(getTestPostClearanceState(post.id)).resolves.toMatchObject({ approved_at: null })
  })
})
