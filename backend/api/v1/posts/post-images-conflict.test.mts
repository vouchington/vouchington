import { getTestPostImagePlacement } from '../../../test-helpers/entities/post-images.mts'
import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { insertTestPost, insertTestImage, createTestUser } from '@voucha/test-helpers'

describe('conditional image replacement', () => {
  it('rejects stale captions without reactivating removed placements and permits an explicit reattachment', async () => {
    const creator = await createTestUser()
    const postId = await insertTestPost({
      title: 'Trip',
      slug: `trip-${creator.id}`,
      createdById: creator.id,
      markdown: 'Trip photos',
    })
    const url = `/api/v1/posts/${postId}/images`
    const request = createRequest()
    await request.authenticateAs(creator)
    const first = { image_id: await insertTestImage(creator.id), order_index: 0, caption: 'Sunset' }
    const second = { image_id: await insertTestImage(creator.id), order_index: 1, caption: 'Lake' }
    const original = [first, second]
    const remaining = [{ ...second, order_index: 0 }]
    await request.put(url).send({ images: original, expected_images: [] }).expect(200)
    await request.put(url).send({ images: remaining, expected_images: original }).expect(200)
    const removed = await getTestPostImagePlacement(postId, first.image_id)
    expect(removed?.retirement_reason).toBe('owner_removed')
    const conflict = await request
      .put(url)
      .send({ images: [first, { ...second, caption: 'A new caption' }], expected_images: original })
      .expect(409)
    expect(conflict.body.code).toBe('POST_IMAGES_CHANGED')
    expect(await getTestPostImagePlacement(postId, first.image_id)).toEqual(removed)
    const attached = await request
      .put(url)
      .send({ images: original, expected_images: remaining })
      .expect(200)
    expect(attached.body.images).toHaveLength(2)
  })
})
