import { searchModeratorActions } from '@services/moderator-actions'
import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertEntityRelation } from '@voucha/test-helpers'
import { readReportPageWith } from '@voucha/test-helpers/report-pages'
import {
  createLink,
  createPair,
  following,
  search,
  VOUCH,
} from '@voucha/test-helpers/api/web-search-links'
import { editUrlVouchNote } from '@services/entity-relations/url-vouch-note'

describe('Vouch note reports', () => {
  it('shows a note only to eligible readers, snapshots it and lets staff remove just the note', async () => {
    const { viewer, friend } = await createPair()
    const { host, urlId } = await createLink()
    const author = createRequest()
    const reader = createRequest()
    const other = createRequest()
    const staff = createRequest()
    await author.authenticateAs(friend)
    await reader.authenticateAs(viewer)
    await other.authenticateAs(await createTestUser())
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    await staff.authenticateAs(moderator)
    await author
      .patch(`/api/v1/users/${friend.id}`)
      .send({ likes_visibility: 'followers' })
      .expect(200)
    await insertEntityRelation(VOUCH, friend.id, urlId)
    await editUrlVouchNote(friend.id, urlId, 'Original text')
    const page = `/api/v1/users/${friend.id}/vouched-links`
    const { note_id } = (await reader.get(page).expect(200)).body.results[0]
    const expected = { id: note_id, text: 'Original text' }
    expect((await following(viewer))[0]?.endorsements).toMatchObject([
      { signal: 'vouched', users: [{ id: friend.id, vouch_note: expected }] },
    ])
    const random = await reader
      .get('/api/v1/web-search/random')
      .query({ scope: 'following' })
      .expect(200)
    expect(random.body.result.endorsements[0].users[0].vouch_note).toEqual(expected)
    const community = await search(viewer, { scope: 'community', query: `site:${host}` })
    expect(JSON.stringify(community)).not.toContain('Original text')
    const report = { entityType: 'user', entityId: friend.id, reason: 'spam', vouchNoteId: note_id }
    await other.post('/api/v1/reports').send(report).expect(404)
    await author.post('/api/v1/reports').send(report).expect(422)
    const response = await reader.post('/api/v1/reports').send(report).expect(201)
    const path = `/api/v1/reports/${response.body.report.id}`
    const list = async () =>
      (
        await readReportPageWith(
          response.body.report.id,
          async after =>
            (
              await staff
                .get('/api/v1/reports')
                .query({ sort: 'created_at_desc', limit: 100, after })
                .expect(200)
            ).body,
        )
      ).results
    expect(await list()).toContainEqual(
      expect.objectContaining({ id: response.body.report.id, can_remove_vouch_note: true }),
    )
    await editUrlVouchNote(friend.id, urlId, 'Changed')
    expect((await staff.get(path).expect(200)).body.report).toMatchObject({
      reported_note: 'Original text',
      url_vouch_note_id: note_id,
      can_remove_vouch_note: true,
    })
    await reader.delete(`${path}/vouch-note`).expect(403)
    await staff.delete(`${path}/vouch-note`).expect(204)
    await staff.delete(`${path}/vouch-note`).expect(204)
    const actions = await searchModeratorActions({
      actorId: moderator.id,
      actionType: 'remove',
      limit: 5,
    })
    expect(actions.results).toMatchObject([
      { report_id: response.body.report.id, target_user_id: friend.id },
    ])
    expect(JSON.stringify(actions.results)).not.toContain('Changed')
    expect((await staff.get(path).expect(200)).body.report.can_remove_vouch_note).toBe(false)
    expect(await list()).toContainEqual(
      expect.objectContaining({ id: response.body.report.id, can_remove_vouch_note: false }),
    )
    expect((await reader.get(page).expect(200)).body.results).toMatchObject([
      { id: urlId, note: null },
    ])
    expect((await staff.get(path).expect(200)).body.report.reported_note).toBe('Original text')
    await reader.post('/api/v1/reports').send(report).expect(404)
  })
})
