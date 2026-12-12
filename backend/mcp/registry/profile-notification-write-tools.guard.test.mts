import { describe, expect, it } from 'vitest'
import { background as notifications } from '@queues/background/queues'
import {
  createTestUser,
  insertTestImage,
  suspendTestUser,
  unsuspendTestUser,
} from '@voucha/test-helpers'
import {
  callRejectedMcpTool,
  callStructuredMcpTool,
  optionArgs,
} from '@voucha/test-helpers/mcp-tool-contract'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { createFollowNotification, listNotifications } from '@services/notifications'
import { getProfile } from '@services/my/profile'
import { createProfileLink, listProfileLinks } from '@services/my/profile-links'
import { getEmailPreferences, getPrivateUserByAny } from '@services/users'
import type { ApiScope } from '@modules/scopes'
import { pickSettings } from '../preference-tool-support.mts'

type Fixture = Awaited<ReturnType<typeof createFixture>>

const PROFILE: ApiScope[] = ['profile:read', 'profile:write']
const NOTIFICATIONS: ApiScope[] = ['notifications:read', 'notifications:write']
const PREFERENCES: ApiScope[] = ['preferences:read', 'preferences:write']

// Every tool, with arguments that would change something for the fixture user.
const TOOLS: [string, ApiScope[], (fixture: Fixture) => Record<string, unknown>][] = [
  ['edit_my_profile', PROFILE, () => optionArgs('bio', { markdown: 'Changed' })],
  ['add_my_profile_link', PROFILE, () => ({ link_type: 'url', url: 'https://example.com/new' })],
  ['edit_my_profile', PROFILE, f => optionArgs('link', { link_id: f.linkIds[0], name: 'Changed' })],
  ['delete_my_profile_link', PROFILE, f => ({ link_id: f.linkIds[0] })],
  ['reorder_my_profile_links', PROFILE, f => ({ ids: [...f.linkIds].toReversed() })],
  [
    'edit_my_profile',
    PROFILE,
    f => optionArgs('display_identity', { profile_image_id: f.imageId }),
  ],
  [
    'mark_notifications_read',
    NOTIFICATIONS,
    f => optionArgs('one', { notification_id: f.notificationId }),
  ],
  ['mark_notifications_read', NOTIFICATIONS, () => optionArgs('all')],
  ['delete_notification', NOTIFICATIONS, f => ({ notification_id: f.notificationId })],
  [
    'edit_my_preferences',
    PREFERENCES,
    () => optionArgs('email', { news_digest_frequency: 'daily' }),
  ],
  [
    'edit_my_preferences',
    PREFERENCES,
    () => optionArgs('general', { follows_visibility: 'nobody' }),
  ],
]

async function createFixture() {
  const caller = { ...(await createTestUser()), membership_plan: 'plus' as const }
  const actor = await createTestUser()
  const [notification] = await createFollowNotification(caller.id, actor.id, actor.username)
  const links = []
  for (const name of ['one', 'two']) {
    links.push(
      await createProfileLink(caller.id, { link_type: 'url', url: `https://example.com/${name}` }),
    )
  }
  return {
    caller,
    notificationId: notification!.id,
    linkIds: links.map(link => link.id),
    imageId: await insertTestImage(caller.id),
  }
}

// Everything the tools can change, read from the primary.
async function snapshot(userId: string) {
  const user = (await getPrivateUserByAny(userId, { readOnly: false })) as Record<string, unknown>
  const jobs = await readAllQueueJobs(notifications)
  return {
    bio: await getProfile(userId),
    links: await listProfileLinks(userId),
    notifications: (await listNotifications(userId)).results.map(row => [row.id, row.read_at]),
    queuedDeletions: jobs.filter(
      job =>
        job.name === 'notifications.processDeleteNotification' &&
        (job.data as { userId?: string }).userId === userId,
    ).length,
    emailPreferences: await getEmailPreferences(userId),
    settings: Object.values(pickSettings(user)),
    identity: [user.use_display_name_from, user.profile_image_id],
  }
}

describe('profile, notification and preference write tools guards — real DB', () => {
  it.each(TOOLS)(
    '%s [%#] changes state only for an authorized call',
    async (name, scopes, args) => {
      const fixture = await createFixture()
      const { caller } = fixture
      const input = args(fixture)
      const before = await snapshot(caller.id)
      const readOnly = scopes.filter(scope => scope.endsWith(':read'))
      expect(await callRejectedMcpTool(caller, name, input, readOnly)).toContain(
        `Tool requires scopes ${scopes.join(', ')}`,
      )
      expect(await snapshot(caller.id)).toEqual(before)

      expect(
        await callRejectedMcpTool({ ...caller, membership_plan: null }, name, input, scopes),
      ).toContain('requires a higher plan')
      expect(await snapshot(caller.id)).toEqual(before)

      expect(
        await callRejectedMcpTool(caller, name, { ...input, user_id: crypto.randomUUID() }, scopes),
      ).toContain('Invalid tool arguments')
      expect(await snapshot(caller.id)).toEqual(before)

      await suspendTestUser(caller.id)
      try {
        const rejection = await callRejectedMcpTool(caller, name, input, scopes)
        expect(JSON.parse(rejection)).toMatchObject({
          error: { status: 403, message: 'Your account has been suspended' },
        })
        expect(await snapshot(caller.id)).toEqual(before)
      } finally {
        await unsuspendTestUser(caller.id)
      }

      await callStructuredMcpTool(caller, name, input, scopes)
      expect(await snapshot(caller.id)).not.toEqual(before)
    },
  )
})
