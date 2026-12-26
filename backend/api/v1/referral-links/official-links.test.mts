import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUserDirect } from '@voucha/test-helpers'
import { addUserRole } from '@services/users/roles-permissions'
import { insertTestTotpAuthenticator } from '@voucha/test-helpers/entities/totp'
import { createReferralProgramFixture } from '@voucha/test-helpers/entities/referral-programs'
import { upsertSystemUser } from '@services/users/system-users'

describe('official-links', () => {
  let regularUser: Awaited<ReturnType<typeof createTestUserDirect>> | null = null
  let adminUser: Awaited<ReturnType<typeof createTestUserDirect>> | null = null
  let referralProgramId: string | null = null
  let testHostname: string | null = null
  let createdLinkId: string | null = null

  beforeAll(async () => {
    await upsertSystemUser('voucha', 'official')

    regularUser = await createTestUserDirect()
    adminUser = await createTestUserDirect({ withEmail: true })
    await insertTestTotpAuthenticator(adminUser!.id, 'official-links-admin')
    await addUserRole(adminUser!.id, 'administrator')

    const fixture = await createReferralProgramFixture({ createdById: regularUser!.id })
    referralProgramId = fixture.referralProgramId
    testHostname = fixture.hostname
  })

  describe('Official Referral Links Routes', () => {
    it('GET /api/v1/referral-programs/:id/official-referral-links returns 403 for regular user', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser!)

      await request
        .get(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .expect(403)
    })

    it('POST /api/v1/referral-programs/:id/official-referral-links returns 403 for regular user', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser!)

      await request
        .post(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .send({ url: `https://${testHostname}/ref/test-${Date.now()}` })
        .expect(403)
    })

    it('rejects malformed official-link bodies without creating a link', async () => {
      const request = createRequest()
      await request.authenticateAsMfa(adminUser!)

      const before = await request
        .get(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .expect(200)
      expect(Array.isArray(before.body.official_referral_links)).toBe(true)
      await request
        .post(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .send({ url: null, unexpected: true })
        .expect(422)
      const after = await request
        .get(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .expect(200)

      expect(after.body.official_referral_links).toHaveLength(
        before.body.official_referral_links.length,
      )
    })

    it('POST /api/v1/referral-programs/:id/official-referral-links returns 201 for admin', async () => {
      const request = createRequest()
      await request.authenticateAsMfa(adminUser!)

      const res = await request
        .post(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .send({ url: `https://${testHostname}/ref/official-${Date.now()}`, label: null })
        .expect(201)
      expect(res.body.official_referral_link.id).toBeTruthy()
      expect(res.body.official_referral_link.label).toBeNull()
      createdLinkId = res.body.official_referral_link.id

      const listed = await request
        .get(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .expect(200)
      const listedLink = listed.body.official_referral_links.find(
        (link: { id: string }) => link.id === createdLinkId,
      )
      const expectedKeys = [
        'activated_at',
        'created_at',
        'created_by_id',
        'deactivated_at',
        'deleted_at',
        'deleted_by_id',
        'id',
        'label',
        'referral_program_id',
        'url',
        'url_id',
        'user_id',
      ]
      expect(Object.keys(res.body.official_referral_link).toSorted()).toEqual(expectedKeys)
      expect(Object.keys(listedLink).toSorted()).toEqual(expectedKeys)
    })

    it('POST /api/v1/referral-programs/:id/official-referral-links returns 409 on duplicate URL', async () => {
      const request = createRequest()
      await request.authenticateAsMfa(adminUser!)

      const duplicateUrl = `https://${testHostname}/ref/duplicate-${Date.now()}`
      await request
        .post(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .send({ url: duplicateUrl })
        .expect(201)

      await request
        .post(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .send({ url: duplicateUrl })
        .expect(409)
    })

    it('pages newest first and continues after a deleted boundary link', async () => {
      const request = createRequest()
      await request.authenticateAsMfa(adminUser!)
      const { referralProgramId: program, hostname } = await createReferralProgramFixture({
        createdById: regularUser!.id,
      })
      const path = `/api/v1/referral-programs/${program}/official-referral-links`
      const older = await request
        .post(path)
        .send({ url: `https://${hostname}/ref/older` })
        .expect(201)
      const newer = await request
        .post(path)
        .send({ url: `https://${hostname}/ref/newer` })
        .expect(201)
      const first = await request.get(path).query({ limit: 1 }).expect(200)
      expect(first.body.official_referral_links).toEqual([newer.body.official_referral_link])
      expect(first.body.page_info.has_next_page).toBe(true)
      const after = first.body.page_info.end_cursor
      expect(after).toEqual(expect.any(String))
      await request
        .get(`/api/v1/referral-programs/${referralProgramId}/official-referral-links`)
        .query({ after })
        .expect(400)
      await request
        .delete(`/api/v1/official-referral-links/${newer.body.official_referral_link.id}`)
        .expect(204)
      const last = await request.get(path).query({ limit: 1, after }).expect(200)
      expect(last.body.official_referral_links).toEqual([older.body.official_referral_link])
      expect(last.body.page_info.has_next_page).toBe(false)
    })

    it('DELETE /api/v1/official-referral-links/:linkId returns 403 for regular user', async () => {
      const request = createRequest()
      await request.authenticateAs(regularUser!)

      await request.delete(`/api/v1/official-referral-links/${createdLinkId}`).expect(403)
    })

    it('DELETE /api/v1/official-referral-links/:linkId returns 204 for admin', async () => {
      const request = createRequest()
      await request.authenticateAsMfa(adminUser!)

      await request.delete(`/api/v1/official-referral-links/${createdLinkId}`).expect(204)
    })

    it('DELETE /api/v1/official-referral-links/:linkId returns 404 for missing link', async () => {
      const request = createRequest()
      await request.authenticateAsMfa(adminUser!)

      await request
        .delete('/api/v1/official-referral-links/00000000-0000-0000-0000-000000000000')
        .expect(404)
    })
  })
})
