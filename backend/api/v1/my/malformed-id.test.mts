import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { enableQueryCapture, stopTestQueryCapture } from '@voucha/test-helpers/query-capture'

describe('Malformed IDs on member routes', () => {
  it.each(['/api/v1/my/conversations/x/messages', '/api/v1/my/notifications/x/redirect-target'])(
    'GET %s rejects a malformed ID before querying PostgreSQL',
    async path => {
      const request = createRequest()
      await request.authenticateAs(await createTestUser())
      enableQueryCapture()
      let queries
      try {
        await request.get(path).expect(422)
      } finally {
        queries = stopTestQueryCapture()
      }
      expect(queries).toEqual([])
    },
  )
})
