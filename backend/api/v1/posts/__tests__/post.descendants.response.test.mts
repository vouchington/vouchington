import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestAgent,
  createTestUser,
  insertTestAgentModeration,
  insertTestAgentPrompt,
  insertTestPost,
} from '@voucha/test-helpers'
import { RuntimeRequestValidatorRegistry } from '@services/runtime-request-validation'
import contracts from '../../../../../api-contracts/v1/request-contracts.json' with { type: 'json' }

const route = 'GET:/api/v1/posts/:idOrSlug/descendants'
const responses = new RuntimeRequestValidatorRegistry({
  version: 1,
  source: 'checked-in-request-contracts',
  components: contracts.components,
  operations: { [route]: { body: contracts.responses[route] } },
})

describe('descendant response contract', () => {
  it('checks staff moderation results and requires post elections even for public pages', async () => {
    const admin = await createTestUser({ administrator: true })
    const rootId = await insertTestPost({
      title: 'Thread',
      slug: `thread-${crypto.randomUUID()}`,
      createdById: admin.id,
      markdown: 'Discussion',
    })
    const postId = await insertTestPost({
      title: '',
      slug: `reply-${crypto.randomUUID()}`,
      createdById: admin.id,
      markdown: 'Reply',
      postType: 'comment',
      parentId: rootId,
      rootId,
    })
    const agent = await createTestAgent({
      agentType: 'moderator',
      activated: true,
      slug: `staff-${crypto.randomUUID().slice(0, 8)}`,
    })
    const promptId = await insertTestAgentPrompt({ agentId: agent.id, activated: true })
    await insertTestAgentModeration({
      postId,
      promptId,
      agentId: agent.id,
      results: { flagged: false },
      flagged: false,
    })
    const path = `/api/v1/posts/${rootId}/descendants`
    const staff = createRequest()
    await staff.authenticateAs(admin)
    const { body } = await staff.get(path).expect(200)
    const moderation = body.post_moderations[postId][0]
    expect(moderation.agent_id).toBe(agent.id)
    expect(body.agent_moderation_elections[moderation.id].id).toBe(moderation.id)
    expect(responses.validateBody(route, body)).toBeNull()

    const { body: page } = await createRequest().get(path).expect(200)
    expect(page).not.toHaveProperty('post_moderations')
    expect(page).not.toHaveProperty('agent_moderation_elections')
    expect(responses.validateBody(route, page)).toBeNull()
    const { post_elections: _, ...incomplete } = page
    expect(responses.validateBody(route, incomplete)).not.toBeNull()
  })
})
