import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertPendingTestImage, updateImageStatus } from '@voucha/test-helpers'

describe('PATCH /api/v1/my/identity profile_image_id', () => {
  it('returns 409 IMAGE_NOT_READY when the image upload is complete but not yet scanned', async () => {
    const user = await createTestUser()
    const imageId = await insertPendingTestImage(user.id)
    await updateImageStatus(imageId, 'complete')

    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .patch('/api/v1/my/identity')
      .send({ profile_image_id: imageId })
      .expect(409)

    expect(response.body.code).toBe('IMAGE_NOT_READY')
  })
})
