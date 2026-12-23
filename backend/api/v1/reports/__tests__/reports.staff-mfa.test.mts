import { describe, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { upsertTestHostnameId } from '@voucha/test-helpers/entities/email-domain-hostname'

async function unapprovedPost() {
  const author = await createTestUser()
  return insertTestPost({
    createdById: author.id,
    slug: `report-staff-mfa-${crypto.randomUUID()}`,
    title: 'Awaiting clearance',
    markdown: 'Not published yet',
    clearanceStatus: 'pending',
  })
}

function privateHostname() {
  return upsertTestHostnameId(
    `private-report-${crypto.randomUUID()}.example.test`,
    {},
    'private_email',
  )
}

describe('POST /api/v1/reports and the staff second factor', () => {
  it.each([
    ['an administrator', 'an unapproved post', 'administrator', 'post', unapprovedPost],
    ['a site moderator', 'an unapproved post', 'moderator', 'post', unapprovedPost],
    ['an administrator', 'a private hostname', 'administrator', 'url_hostname', privateHostname],
  ] as const)(
    'takes a report from %s on %s only with a verified factor',
    async (_who, _what, role, entityType, createTarget) => {
      const [staff, entityId] = await Promise.all([
        createTestUser({ extraRoles: [role] }),
        createTarget(),
      ])
      const request = createRequest()
      const report = () =>
        request.post('/api/v1/reports').send({ entityType, entityId, reason: 'spam' })

      await request.authenticateAsRaw(staff)
      await report().expect(404)

      await request.authenticateAsMfa(staff)
      await report().expect(201)
    },
  )
})
