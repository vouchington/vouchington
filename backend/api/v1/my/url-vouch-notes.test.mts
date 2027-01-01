import { randomUUID } from 'node:crypto'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as provider from '@modules/openai-utils/moderate'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createOpenAIModerationResponse,
  createTestUser,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { streamVouchNotes } from '@services/account-data-requests/stream'

async function exportedNotes(id: string) {
  const rows = []
  for await (const row of streamVouchNotes(id)) rows.push(row)
  return rows
}

const path = '/api/v1/my/url-vouches'

it('edits one canonical note without changing vouch time and removes it with the vouch', async () => {
  const user = await createTestUser()
  const request = createRequest()
  await request.authenticateAs(user)
  const hostname = `vouch-${randomUUID()}.com`
  const hostnameId = await insertTestUrlHostname({ hostname })
  const url = `https://${hostname}/page`
  const id = await insertTestUrl({ url, hostnameId })
  const variant = await insertTestUrl({ url: url + '2', hostnameId, canonicalUrlId: id })
  const edit = (note: string | null) => request.patch(`${path}/${variant}/note`).send({ note })
  const read = async () => (await request.get(path).expect(200)).body.results[0]
  const check = vi
    .spyOn(provider, 'requestOpenAIModeration')
    .mockResolvedValue(createOpenAIModerationResponse())
  onTestFinished(() => check.mockRestore())
  await edit('missing').expect(404)
  await request.post(path).send({ url, note: '  Original  ' }).expect(201)
  const first = await read()
  expect(first).toMatchObject({ id, note: 'Original', note_id: expect.any(String) })
  await edit('Updated').expect(204)
  expect(await read()).toEqual({ ...first, note: 'Updated' })
  expect(await exportedNotes(user.id)).toEqual([{ id: first.note_id, url_id: id, note: 'Updated' }])
  await edit(null).expect(204)
  expect(await read()).toEqual({ ...first, note: null, note_id: null })
  await edit('Again').expect(204)
  await request.delete(`/api/v1/bookmarks/url/${id}/vouch`).expect(204)
  expect(await exportedNotes(user.id)).toEqual([])
})
