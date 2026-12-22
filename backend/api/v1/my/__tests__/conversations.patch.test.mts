import { describe, it, expect, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { createConversation } from '@services/conversations-messages/create'
import { getConversationById } from '@services/conversations-messages'

describe('PATCH /api/v1/my/conversations/:conversationId', () => {
  it('returns the updated transcript and does not repeat the conversation read', async () => {
    const user = await createTestUser()
    const conversation = await createConversation(user.id, 'Original title')
    const request = createRequest()
    await request.authenticateAs(user)

    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    vi.stubEnv('VITEST_DIAGNOSTICS', '1')
    try {
      const result = await request
        .patch(`/api/v1/my/conversations/${conversation.id}`)
        .send({ title: 'Updated title' })
        .expect(200)

      expect(result.body.conversation).toEqual({
        id: conversation.id,
        title: 'Updated title',
        created_at: conversation.created_at.toISOString(),
        updated_at: expect.any(String),
      })
      const profileLines = stderr.mock.calls
        .map(([chunk]) => String(chunk))
        .filter(line => line.startsWith('[pg-request-profile]'))
      expect(profileLines).toHaveLength(1)
      expect(profileLines[0]).toContain('route=PATCH /api/v1/my/conversations/:conversationId ')
      expect(profileLines[0]).not.toContain('fetchConversationById')
    } finally {
      stderr.mockRestore()
      vi.unstubAllEnvs()
    }

    expect((await getConversationById(conversation.id))?.title).toBe('Updated title')
  })
})
