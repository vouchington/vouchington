import { renderListedNotification } from '../../test-helpers/services/notifications/render-listed-notification.mts'
import { it, expect, describe } from 'vitest'
import {
  createTestUserDirect,
  insertTestCommunity,
  insertTestUserWarning,
} from '@voucha/test-helpers'
import { createUserWarningNotification } from './create-user-warning-notification.mts'
import { listNotifications } from './list.mts'

describe('create-user-warning-notification', () => {
  it('inserts a user_warning notification with /my/warnings target path', async () => {
    const user = await createTestUserDirect()
    const issuer = await createTestUserDirect()
    const warning = await insertTestUserWarning({
      userId: user.id,
      issuedById: issuer.id,
      reason: 'Test warning for notification',
    })

    await createUserWarningNotification(user.id, warning.id, warning.community_id)

    const { notifications } = await listNotifications(user.id)
    const notif = Object.values(notifications).find(n => n.entity_type === 'user_warning')
    expect(notif?.target_path).toBe('/my/warnings')
    expect(notif?.user_warning_id).toBe(warning.id)
    expect(notif?.community_id).toBeNull()
  })

  it('renders the warning public message as the body when one was written', async () => {
    const user = await createTestUserDirect()
    const issuer = await createTestUserDirect()
    const publicMessage = 'Please review the community guidelines.'
    const community = await insertTestCommunity({ createdById: issuer.id, visibility: 'public' })
    const warning = await insertTestUserWarning({
      communityId: community.id,
      userId: user.id,
      issuedById: issuer.id,
      reason: 'Test warning with public message',
      publicMessage,
    })

    await createUserWarningNotification(user.id, warning.id, warning.community_id)

    const page = await listNotifications(user.id)
    const notif = Object.values(page.notifications).find(n => n.entity_type === 'user_warning')
    expect(notif?.community_id).toBe(community.id)
    expect(page.communities[community.id]?.name).toBe(community.name)
    expect(renderListedNotification(page, notif!.id).body).toBe(publicMessage)
  })
})
