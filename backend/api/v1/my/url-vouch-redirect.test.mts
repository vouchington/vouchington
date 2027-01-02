import { entityRelationsWorkConfig } from '@services/entity-relations/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, it, expect, vi, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createLink,
  createPair,
  following,
  removeBlockedAddressVouches,
} from '@voucha/test-helpers/api/web-search-links'
import { createOpenAIModerationResponse } from '@voucha/test-helpers'
import * as provider from '@modules/openai-utils/moderate'
import { setCanonicalUrl } from '@services/urls/set-canonical'
import { streamVouchNotes } from '@services/account-data-requests/stream'

const path = '/api/v1/my/url-vouches'
describe('Vouches after permanent redirects', () => {
  it('keeps the same note on all three lists, edits through the new page and removes it', async () => {
    const { friend, viewer } = await createPair()
    const { host } = await createLink()
    const target = await createLink()
    const author = createRequest()
    const reader = createRequest()
    await author.authenticateAs(friend)
    await reader.authenticateAs(viewer)
    const moderation = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValue(createOpenAIModerationResponse())
    onTestFinished(() => moderation.mockRestore())
    const original = await author
      .post(path)
      .send({ url: `https://${host}/before`, note: 'First' })
      .expect(201)
    const source = original.body.url_id
    const mine = async () => (await author.get(path).expect(200)).body.results
    const id = (await mine())[0].note_id
    await setCanonicalUrl(source, target.urlId)
    async function check(note: string) {
      const expected = [{ id: target.urlId, note_id: id, note }]
      expect(await mine()).toMatchObject(expected)
      expect(
        (await reader.get(`/api/v1/users/${friend.id}/vouched-links`).expect(200)).body.results,
      ).toMatchObject(expected)
      expect((await following(viewer))[0]?.endorsements).toMatchObject([
        { signal: 'vouched', users: [{ id: friend.id, vouch_note: { id, text: note } }] },
      ])
    }
    await check('First')
    await author.patch(`${path}/${target.urlId}/note`).send({ note: 'Second' }).expect(204)
    await check('Second')
    await author.delete(`/api/v1/bookmarks/url/${target.urlId}/vouch`).expect(204)
    expect(await mine()).toEqual([])
    expect(await exportedNotes(friend.id)).toEqual([])
  })
  it.each(['edit', 'clear', 'dialog', 'block'])(
    'merges two addresses and resolves competing notes on %s',
    async action => {
      const { friend, viewer } = await createPair()
      const author = createRequest()
      const reader = createRequest()
      await author.authenticateAs(friend)
      await reader.authenticateAs(viewer)
      const moderation = vi
        .spyOn(provider, 'requestOpenAIModeration')
        .mockResolvedValue(createOpenAIModerationResponse())
      onTestFinished(() => moderation.mockRestore())
      const first = `https://${(await createLink()).host}/first`
      const second = `https://${(await createLink()).host}/second`
      const post = async (url: string, note: string) =>
        (await author.post(path).send({ url, note }).expect(201)).body.url_id
      const a = await post(first, 'First')
      const b = await post(second, 'Second')
      await setCanonicalUrl(a, b)
      onTestFinished(
        overrideDynamicConfigFieldsForTest(entityRelationsWorkConfig, {
          alias_resolution_batch_size: 1,
        }),
      )
      const mine = (await author.get(`${path}?limit=1`).expect(200)).body
      expect(mine.page_info.has_next_page).toBe(false)
      expect(mine.results).toMatchObject([{ id: b, note: 'First' }])
      const id = mine.results[0].note_id
      expect(
        (await reader.get(`/api/v1/users/${friend.id}/vouched-links`).expect(200)).body.results,
      ).toMatchObject([{ id: b, note_id: id, note: 'First' }])
      expect((await following(viewer))[0]?.endorsements).toMatchObject([
        { signal: 'vouched', users: [{ id: friend.id, vouch_note: { id, text: 'First' } }] },
      ])
      const hidden = (await exportedNotes(friend.id)).find(row => row.url_id === b)!
      await reader
        .post('/api/v1/reports')
        .send({ entityType: 'user', entityId: friend.id, reason: 'spam', vouchNoteId: hidden.id })
        .expect(404)
      if (action === 'block') {
        await removeBlockedAddressVouches(a)
      } else if (action === 'dialog') await post(second, 'Changed')
      else
        await author
          .patch(`${path}/${b}/note`)
          .send({ note: action === 'edit' ? 'Changed' : null })
          .expect(204)
      const created_at = expect.any(Date)
      const expected = action === 'block' ? hidden : { id, url_id: a, note: 'Changed', created_at }
      expect(await exportedNotes(friend.id)).toEqual(action === 'clear' ? [] : [expected])
      expect((await author.get(path).expect(200)).body.results).toMatchObject([
        { id: b, note: action === 'clear' ? null : expected.note },
      ])
    },
  )
})

async function exportedNotes(id: string) {
  const rows = []
  for await (const row of streamVouchNotes(id)) rows.push(row)
  return rows
}
