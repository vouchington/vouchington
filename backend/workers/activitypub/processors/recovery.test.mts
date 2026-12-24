import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  listDepartedMembers,
  listRecipientInboxPage,
  recordRecipientInbox,
  removeRecipientInbox,
  removeRecipientInboxBatch,
} from '@services/activitypub-delivery'
import { updateUserFields } from '@services/users'
import {
  ageTestDeparture,
  createPublishingMember,
  followFromRemoteServer,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { recoverDistributionsPage } from './recovery.mts'

describe('recovery', () => {
  it('stops looking at a member once no server is left to tell', async () => {
    const { id: before } = await createPublishingMember()
    const [settled, recent, waiting, followed] = await Promise.all([
      createPublishingMember(),
      createPublishingMember(),
      createPublishingMember(),
      createPublishingMember(),
    ])
    const members = [settled.id, recent.id, waiting.id, followed.id]
    // A follow whose Accept was never sent has no recorded server, but still has to end.
    await followFromRemoteServer(followed.id)
    await recordRecipientInbox(waiting.id, `https://${randomUUID()}.example/inbox`)
    for (const id of members) await updateUserFields(id, { is_fediverse_federation_enabled: false })
    await Promise.all([settled, waiting, followed].map(member => ageTestDeparture(member.id, 1)))
    await recoverDistributionsPage({ source: 'departures', cursor: before }, 1000)

    const listed = (await listDepartedMembers(before, 1000)).map(member => member.id)
    expect(members.filter(id => listed.includes(id))).toEqual([recent.id, waiting.id, followed.id])
  })

  it('gives up on a server a month after the member left', async () => {
    const { id: before } = await createPublishingMember()
    const [waiting, expired] = await Promise.all([
      createPublishingMember(),
      createPublishingMember(),
    ])
    for (const member of [waiting, expired]) {
      await recordRecipientInbox(member.id, `https://${randomUUID()}.example/inbox`)
      await updateUserFields(member.id, { is_fediverse_federation_enabled: false })
    }
    await ageTestDeparture(expired.id, 31)
    await recoverDistributionsPage({ source: 'departures', cursor: before }, 1000)

    expect(await listRecipientInboxPage(waiting.id, null, 10)).toHaveLength(1)
    expect(await listRecipientInboxPage(expired.id, null, 10)).toEqual([])
  })

  it('keeps the servers of a member who opted in again since the members were listed', async () => {
    const member = await createPublishingMember()
    await recordRecipientInbox(member.id, `https://${randomUUID()}.example/inbox`)
    await ageTestDeparture(member.id, 31)
    const [recorded] = await listRecipientInboxPage(member.id, null, 10)

    await removeRecipientInbox(member.id, recorded!.inbox_url)
    expect(await removeRecipientInboxBatch([member.id], 10)).toBe(0)
    expect(await listRecipientInboxPage(member.id, null, 10)).toHaveLength(1)
  })
})
