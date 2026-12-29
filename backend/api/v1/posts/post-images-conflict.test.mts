import {
  markImageModerationFlagged,
  markImageDeleted,
} from '../../../test-helpers/entities/images.mts'
import {
  allowTestPostImageDelivery,
  getTestPostImagePlacement,
} from '../../../test-helpers/entities/post-images.mts'
import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { insertTestPost, insertTestImage, createTestUser } from '@voucha/test-helpers'

describe('conditional image replacement', () => {
  it('reports stale captions before validating a removed and subsequently deleted photo', async () => {
    const creator = await createTestUser()
    const postId = await insertTestPost({
      title: 'Archive',
      slug: `archive-${creator.id}`,
      createdById: creator.id,
      markdown: 'Archive photos',
    })
    const url = `/api/v1/posts/${postId}/images`
    const request = createRequest()
    await request.authenticateAs(creator)
    const photo = { image_id: await insertTestImage(creator.id), order_index: 0 }
    await request
      .put(url)
      .send({ images: [{ ...photo, image_id: photo.image_id.toUpperCase() }], expected_images: [] })
      .expect(200)
    await request
      .put(url)
      .send({ images: [], expected_images: [photo] })
      .expect(200)
    await markImageDeleted(photo.image_id)
    const conflict = await request
      .put(url)
      .send({
        images: [{ ...photo, caption: 'Unsent caption' }],
        expected_images: [photo],
      })
      .expect(409)
    expect(conflict.body.code).toBe('POST_IMAGES_CHANGED')
  })

  it('protects new placements even before delivery completes', async () => {
    const creator = await createTestUser()
    const postId = await insertTestPost({
      title: 'Album',
      slug: `album-${creator.id}`,
      createdById: creator.id,
      markdown: 'Album photos',
    })
    const url = `/api/v1/posts/${postId}/images`
    const request = createRequest()
    await request.authenticateAs(creator)
    const first = { image_id: await insertTestImage(creator.id), order_index: 0 }
    const added = { image_id: await insertTestImage(creator.id), order_index: 1 }
    await request
      .put(url)
      .send({ images: [first], expected_images: [] })
      .expect(200)
    await allowTestPostImageDelivery({ postId, imageId: first.image_id })
    await request
      .put(url)
      .send({ images: [first, added], expected_images: [first] })
      .expect(200)
    const conflict = await request
      .put(url)
      .send({
        images: [{ ...first, caption: 'Edited elsewhere' }],
        expected_images: [first],
      })
      .expect(409)
    expect(conflict.body.code).toBe('POST_IMAGES_CHANGED')
    expect((await getTestPostImagePlacement(postId, added.image_id))?.retired_at).toBeNull()
  })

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
    await request.put(url).send({ images: original }).expect(422)
    await request.put(url).send({ images: original, expected_images: [] }).expect(200)
    await request
      .put(url)
      .send({
        images: remaining,
        expected_images: [{ ...second, image_id: second.image_id.toUpperCase() }, first],
      })
      .expect(200)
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

  it('accepts a visible caption edit when the other photo is withheld by moderation', async () => {
    const creator = await createTestUser()
    const postId = await insertTestPost({
      title: 'Photos',
      slug: `photos-${creator.id}`,
      createdById: creator.id,
      markdown: 'Two photos',
    })
    const url = `/api/v1/posts/${postId}/images`
    const request = createRequest()
    await request.authenticateAs(creator)
    const hidden = { image_id: await insertTestImage(creator.id), order_index: 0 }
    const visible = { image_id: await insertTestImage(creator.id), order_index: 1, caption: 'Lake' }
    await request
      .put(url)
      .send({ images: [hidden, visible], expected_images: [] })
      .expect(200)
    await allowTestPostImageDelivery({ postId, imageId: visible.image_id })
    await markImageModerationFlagged(hidden.image_id)
    const current = await request.get(url).expect(200)
    expect(current.body.images).toEqual([expect.objectContaining(visible)])
    const images = [{ ...visible, order_index: 0, caption: 'Lake at sunset' }]
    await request.put(url).send({ images, expected_images: [] }).expect(409)
    const result = await request
      .put(url)
      .send({ images, expected_images: [visible] })
      .expect(200)
    expect(result.body.images).toEqual([expect.objectContaining(images[0])])
    expect((await getTestPostImagePlacement(postId, hidden.image_id))?.retirement_reason).toBe(
      'owner_removed',
    )
  })
})
