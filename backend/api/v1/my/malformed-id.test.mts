import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { measureRequest } from '@voucha/test-helpers/api/request-query-profile'

describe('Malformed IDs on member routes', () => {
  it.each(['/api/v1/my/conversations/x/messages', '/api/v1/my/notifications/x/redirect-target'])(
    'GET %s rejects a malformed ID before querying PostgreSQL',
    async path => {
      const request = createRequest()
      await request.authenticateAs(await createTestUser())

      const measured = await measureRequest(id =>
        request.get(path).set('x-test-profile', id).expect(422),
      )

      // Both routes validate the ID before `requireAuth`, so not even authentication may query.
      expect(measured.issued).toEqual([])
    },
  )
})
