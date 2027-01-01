import { describe, it, expect, vi, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createLink, createPair, following } from '@voucha/test-helpers/api/web-search-links'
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
      .send({ url: 'https://' + host + '/before', note: 'First' })
      .expect(201)
    const source = original.body.url_id
    const mine = async () => (await author.get(path).expect(200)).body.results
    const id = (await mine())[0].note_id
    await setCanonicalUrl(source, target.urlId)
    async function check(note: string) {
      const expected = [{ id: target.urlId, note_id: id, note }]
      expect(await mine()).toMatchObject(expected)
      expect(
        (await reader.get('/api/v1/users/' + friend.id + '/vouched-links').expect(200)).body
          .results,
      ).toMatchObject(expected)
      expect((await following(viewer))[0]?.endorsements).toMatchObject([
        { signal: 'vouched', users: [{ id: friend.id, vouch_note: { id, text: note } }] },
      ])
    }
    await check('First')
    await author
      .patch(path + '/' + target.urlId + '/note')
      .send({ note: 'Second' })
      .expect(204)
    await check('Second')
    await author.delete('/api/v1/bookmarks/url/' + target.urlId + '/vouch').expect(204)
    expect(await mine()).toEqual([])
    expect(await Array.fromAsync(streamVouchNotes(friend.id))).toEqual([])
  })
})
