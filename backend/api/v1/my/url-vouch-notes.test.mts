import { createTestReAuthenticationClaim } from '@voucha/test-helpers/re-authentication'
import { drainUserDeletionForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { deleteOwnAccount } from '@services/users/delete'
import { editUrlVouchNote } from '@services/entity-relations/url-vouch-note'
import { removeUrlVouches } from '@services/bookmarks/remove-url-vouches'
import { setAccountTypeTestUserKind } from '@voucha/test-helpers/account-types'
import { getFollowerDistributionNoteMax } from '@services/user-product-limits'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as provider from '@modules/openai-utils/moderate'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createOpenAIModerationResponse,
  createTestUser,
  createTestUserDirect,
  createTestUrlWithHostname,
  insertEntityRelation,
  suspendTestUser,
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

describe('Vouch notes', () => {
  it('edits one canonical note without changing vouch time and removes it with the vouch', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    const hostname = `vouch-${randomUUID()}.com`
    const hostnameId = await insertTestUrlHostname({ hostname })
    const url = `https://${hostname}/page`
    const id = await insertTestUrl({ url, hostnameId })
    const variant = await insertTestUrl({ url: `${url}2`, hostnameId, canonicalUrlId: id })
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
    expect(await exportedNotes(user.id)).toEqual([
      { id: first.note_id, url_id: id, note: 'Updated', created_at: expect.any(Date) },
    ])
    await edit(null).expect(204)
    expect(await read()).toEqual({ ...first, note: null, note_id: null })
    await edit('Again').expect(204)
    await request.delete(`/api/v1/bookmarks/url/${id}/vouch`).expect(204)
    expect(await exportedNotes(user.id)).toEqual([])
  })

  it('refuses a flagged or unchecked draft without creating the vouch and counts Unicode characters', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    const url = `https://vouch-${randomUUID()}.com/`
    const check = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValueOnce(createOpenAIModerationResponse(true, { hate: true }))
      .mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValue(createOpenAIModerationResponse())
    onTestFinished(() => check.mockRestore())
    const send = (note: string) => request.post(path).send({ url, note })
    const note = '🌳'.repeat(getFollowerDistributionNoteMax())
    expect((await send(`${note}a`).expect(400)).body.code).toBe('NOTE_TOO_LONG')
    await send('a\0b').expect(400)
    expect(check).not.toHaveBeenCalled()
    const denied = await send('Rejected').expect(400)
    expect(JSON.stringify(denied.body)).toContain('MODERATION_VIOLATION')
    await send('Unchecked').expect(503)
    expect((await request.get(path).expect(200)).body.results).toEqual([])
    await send(note).expect(201)
    expect((await request.get(path).expect(200)).body.results[0].note).toBe(note)
  })

  it.each(['suspended', 'official', 'unverified'])(
    'rejects edits from a %s account',
    async kind => {
      const user = kind === 'unverified' ? await createTestUserDirect() : await createTestUser()
      const id = await createTestUrlWithHostname()
      await insertEntityRelation('relation__user__vouch__url', user.id, id)
      await editUrlVouchNote(user.id, id, 'Before')
      if (kind === 'official') await setAccountTypeTestUserKind(user.id, 'official')
      if (kind === 'suspended') await suspendTestUser(user.id)
      const request = createRequest()
      await request.authenticateAs(user)
      await request.patch(`${path}/${id}/note`).send({ note: 'Draft' }).expect(403)
      await request.patch(`${path}/${id}/note`).send({ note: null }).expect(204)
      expect(await exportedNotes(user.id)).toEqual([])
    },
  )

  it('never leaves a note behind when removal races a writer', async () => {
    const user = await createTestUser()
    const id = await createTestUrlWithHostname()
    await insertEntityRelation('relation__user__vouch__url', user.id, id)
    const [edit, remove] = await Promise.allSettled([
      editUrlVouchNote(user.id, id, 'A note'),
      removeUrlVouches(user, id),
    ])
    expect(remove.status).toBe('fulfilled')
    expect(edit.status === 'fulfilled' || edit.reason.status === 404).toBe(true)
    expect(await exportedNotes(user.id)).toEqual([])
  })

  it('erases notes when the account is deleted', async () => {
    const user = await createTestUser()
    const id = await createTestUrlWithHostname()
    await insertEntityRelation('relation__user__vouch__url', user.id, id)
    await editUrlVouchNote(user.id, id, 'A note')
    expect(await exportedNotes(user.id)).toHaveLength(1)
    await deleteOwnAccount(await createTestReAuthenticationClaim(user.id)).then(
      drainUserDeletionForTest,
    )
    expect(await exportedNotes(user.id)).toEqual([])
  })
})
