import agentPromptsFixture from '../../../../api-fixtures/v1/responses/web.communities.agent-prompts.default.json'
import { expectApiWrapperCall } from '@/test-helpers/api-wrapper'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createCommunityAgentPrompt,
  fetchCommunityAgentPrompts,
  updateCommunityAgentPrompt,
  deleteCommunityAgentPrompt,
  allocateCommunityAgentPromptSlot,
  deallocateCommunityAgentPromptSlot,
  fetchCommunityAgentPromptHistory,
  simulateCommunityAutomod,
} from './community-agent-prompts'

const { mockGet, mockPost, mockPatch, mockDelete } = vi.hoisted(() => ({
  mockGet: vi.fn<VitestLooseMock>(),
  mockPost: vi.fn<VitestLooseMock>(),
  mockPatch: vi.fn<VitestLooseMock>(),
  mockDelete: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('./instance'),
  () =>
    ({
      clientApi: {
        get: mockGet,
        post: mockPost,
        patch: mockPatch,
        delete: mockDelete,
      },
    }) as unknown as typeof import('./instance'),
)

describe('community-agent-prompts client api helpers', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockPost.mockReset()
    mockPatch.mockReset()
    mockDelete.mockReset()
    mockPost.mockResolvedValue({ community_agent_prompt: { id: 'prompt-1' } })
    mockPatch.mockResolvedValue({ community_agent_prompt: { id: 'prompt-1' } })
    mockDelete.mockResolvedValue(undefined)
  })

  it('requests an opaque continuation with an encoded community slug', async () => {
    const response: Awaited<ReturnType<typeof fetchCommunityAgentPrompts>> = {
      ...(agentPromptsFixture as Awaited<ReturnType<typeof fetchCommunityAgentPrompts>>),
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }
    await expectApiWrapperCall({
      mock: mockGet,
      response,
      call: () =>
        fetchCommunityAgentPrompts('community/name', { after: 'opaque-cursor', limit: 25 }),
      expectedArgs: [
        '/api/v1/communities/community%2Fname/agent-prompts',
        { searchParams: { after: 'opaque-cursor', limit: '25' } },
      ],
    })
  })

  describe('createCommunityAgentPrompt', () => {
    it('calls POST /api/v1/communities/:slug/agent-prompts with body', async () => {
      const body = { prompt: 'You are a moderation agent.' }
      await createCommunityAgentPrompt('my-community', body)
      expect(mockPost).toHaveBeenCalledWith('/api/v1/communities/my-community/agent-prompts', body)
    })
  })

  describe('updateCommunityAgentPrompt', () => {
    it('calls PATCH /api/v1/communities/:slug/agent-prompts/:promptId with body', async () => {
      const body = { prompt: 'Updated prompt.' }
      await updateCommunityAgentPrompt('my-community', 'prompt-1', body)
      expect(mockPatch).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/agent-prompts/prompt-1',
        body,
      )
    })
  })

  describe('deleteCommunityAgentPrompt', () => {
    it('calls DELETE /api/v1/communities/:slug/agent-prompts/:promptId', async () => {
      await deleteCommunityAgentPrompt('my-community', 'prompt-1')
      expect(mockDelete).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/agent-prompts/prompt-1',
      )
    })
  })

  describe('allocateCommunityAgentPromptSlot', () => {
    it('calls POST /api/v1/communities/:slug/agent-prompts/:promptId/allocations', async () => {
      mockPost.mockResolvedValueOnce(undefined)
      await allocateCommunityAgentPromptSlot('my-community', 'prompt-1')
      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/agent-prompts/prompt-1/allocations',
      )
    })
  })

  describe('deallocateCommunityAgentPromptSlot', () => {
    it('calls DELETE /api/v1/communities/:slug/agent-prompts/:promptId/allocations', async () => {
      await deallocateCommunityAgentPromptSlot('my-community', 'prompt-1')
      expect(mockDelete).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/agent-prompts/prompt-1/allocations',
      )
    })
  })

  describe('fetchCommunityAgentPromptHistory', () => {
    it('calls GET /api/v1/communities/:slug/agent-prompts/history with no options', async () => {
      mockGet.mockResolvedValueOnce({ entries: [], next_cursor: null })
      await fetchCommunityAgentPromptHistory('my-community')
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/agent-prompts/history',
        { searchParams: {} },
      )
    })

    it('passes promptId as searchParam when provided', async () => {
      mockGet.mockResolvedValueOnce({ entries: [], next_cursor: null })
      await fetchCommunityAgentPromptHistory('my-community', { promptId: 'prompt-1' })
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/agent-prompts/history',
        { searchParams: { promptId: 'prompt-1' } },
      )
    })

    it('passes before as searchParam when provided', async () => {
      mockGet.mockResolvedValueOnce({ entries: [], next_cursor: null })
      await fetchCommunityAgentPromptHistory('my-community', { before: 'cursor-abc' })
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/agent-prompts/history',
        { searchParams: { before: 'cursor-abc' } },
      )
    })
  })

  describe('simulateCommunityAutomod', () => {
    it('calls POST /api/v1/communities/:slug/automod/simulate with body', async () => {
      const body = { prompt_id: 'prompt-1', time_window_hours: 168, limit: 25 }
      mockPost.mockResolvedValueOnce({ simulation: { sample_count: 0 }, results: [] })
      await simulateCommunityAutomod('my-community', body)
      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/automod/simulate',
        body,
      )
    })
  })
})
