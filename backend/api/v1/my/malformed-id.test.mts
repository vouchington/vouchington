import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { enableQueryCapture, stopTestQueryCapture } from '@voucha/test-helpers/query-capture'

const requestAnnotations = [
  'isDurablyRevoked',
  'getPrivateUserByAny',
  'fetchConversationById',
  'getNotificationRedirectTarget',
]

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
      // The shared server also captures jobs from unrelated in-process workers.
      const requestQueries = queries.filter(({ text }) =>
        requestAnnotations.some(annotation => text.includes(`/* ${annotation} */`)),
      )
      expect(requestQueries).toEqual([])
    },
  )
})
