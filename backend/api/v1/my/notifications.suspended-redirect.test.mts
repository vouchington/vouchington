import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createPostWithEntityListenerCompletion as createTestPost } from '@voucha/test-helpers/entity-listener-posts'
import { createTestUser } from '@voucha/test-helpers'
import { reconcileNotificationsForPost } from '@services/notifications/reconcile-post'

describe('suspended notification redirect lookup', () => {
  it('returns the owned target and leaves the notification unread', async () => {
    const recipient = await createTestUser()
    const replier = await createTestUser()
    const root = await createTestPost({ user: recipient, title: `Root ${crypto.randomUUID()}` })
    const reply = await createTestPost({
      user: replier,
      post_type: 'comment',
      parent_post_id: root.id,
      title: '',
      markdown: 'Reply body',
    })
    await reconcileNotificationsForPost(reply.id)

    const request = createRequest()
    await request.authenticateAs(recipient)
    const list = await request.get('/api/v1/my/notifications').expect(200)
    const notificationId = list.body.results[0].id as string
    const targetPath = list.body.notifications[notificationId].target_path as string

    await suspendUserForTest(recipient.id)

    const redirect = await request
      .get(`/api/v1/my/notifications/${notificationId}/redirect-target`)
      .expect(200)
    expect(redirect.body.target_url).toBe(targetPath)
    const unread = await request.get('/api/v1/my/notifications/unread').expect(200)
    expect(unread.body.unread_count).toBeGreaterThan(0)
  })
})
