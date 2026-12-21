import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: {
        delete: vi.fn<VitestLooseMock>(),
        get: vi.fn<VitestLooseMock>(),
        post: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { loadWebApiFixture } from '../../../../test-helpers/api-responses/fixture-loader'
import { expectApiWrapperCall } from '../../../../test-helpers/api-wrapper'
import {
  createTopicAliases,
  deleteTopicAlias,
  fetchTopicAliases,
  fetchTopic,
  linkTopicAlias,
  mergeTopicAliases,
  fetchTopicMergeOperation,
  unlinkTopicAlias,
} from '../topics'

const mockDelete = vi.mocked(clientApi.delete)
const mockGet = vi.mocked(clientApi.get)
const mockPost = vi.mocked(clientApi.post)

describe('topics client API', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('POSTs topic alias merges to the source merge endpoint', async () => {
    const response = {
      topic_merge: {
        id: 'merge-operation',
        source_topic_id: 'source-topic',
        destination_topic_id: 'destination-topic',
        status: 'queued',
        stage: 'preflight',
        created_at: '2026-01-01T00:00:00.000Z',
        completed_at: null,
        error_code: null,
        status_url: '/api/v1/topics/source-topic/merges/merge-operation',
      },
    }
    mockPost.mockResolvedValueOnce(response)

    await expect(mergeTopicAliases('source-topic', 'destination-topic')).resolves.toBe(response)
    expect(mockPost).toHaveBeenCalledWith('/api/v1/topics/source-topic/merges', {
      destination_id_or_slug: 'destination-topic',
    })
  })

  it('sends a null experience template when the admin explicitly chooses no template', async () => {
    await mergeTopicAliases('source-topic', 'destination-topic', null)
    expect(mockPost).toHaveBeenCalledWith('/api/v1/topics/source-topic/merges', {
      destination_id_or_slug: 'destination-topic',
      experience_template_key: null,
    })
  })

  it('reads the admitted operation without resubmitting a merge', async () => {
    const response: import('@/types/api-responses').TopicMergeResponseBody = {
      topic_merge: {
        id: 'merge-operation',
        source_topic_id: 'source-topic',
        destination_topic_id: 'destination-topic',
        status: 'running',
        stage: 'references',
        created_at: '2026-01-01T00:00:00.000Z',
        completed_at: null,
        error_code: null,
        status_url: '/api/v1/topics/source-topic/merges/merge-operation',
      },
    }
    await expectApiWrapperCall({
      mock: mockGet,
      response,
      call: () => fetchTopicMergeOperation('source-topic', 'merge-operation'),
      expectedArgs: ['/api/v1/topics/source-topic/merges/merge-operation'],
    })
    expect(mockPost).not.toHaveBeenCalled()
  })

  it('fetches public topic placement through the detail endpoint', async () => {
    const response = loadWebApiFixture('web.topics.show.default')
    mockGet.mockResolvedValueOnce(response)

    const topic = await fetchTopic('test-topic')

    expect(topic?.logo_image_placement).toEqual({
      image_id: '00000000-0000-7000-8000-000000000205',
      placement_id: '00000000-0000-7000-8000-000000000306',
      placement_revision: 3,
    })
    expect(topic?.hero_image_placement).toEqual({
      image_id: '00000000-0000-7000-8000-000000000206',
      placement_id: '00000000-0000-7000-8000-000000000307',
      placement_revision: 4,
    })
    expect(response.counts_are_minimum).toBe(true)
    expect(response.topic_metrics).toMatchObject({
      count: { discussions: 1, latest: 1 },
    })
    expect(mockGet).toHaveBeenCalledWith('/api/v1/topics/test-topic')
  })

  it('creates topic aliases', async () => {
    const response = { added: [{ id: 'alias-id', alias: 'travel-deals' }] }
    mockPost.mockResolvedValueOnce(response)

    await expect(createTopicAliases('topic-1', 'travel-deals')).resolves.toBe(response)
    expect(mockPost).toHaveBeenCalledWith('/api/v1/topics/topic-1/aliases', {
      aliases: 'travel-deals',
    })
  })

  it('deletes the alias by the UUID returned on the page', async () => {
    const id = '70000000-0000-7000-8000-000000005173'
    mockGet.mockResolvedValueOnce({
      results: [{ id, alias: 'travel', topic_id: 'topic-1' }],
      page_info: { has_next_page: false, start_cursor: 'cursor', end_cursor: null },
    })
    const page = await fetchTopicAliases('topic-1')
    mockDelete.mockResolvedValueOnce({
      topic_alias_id: id,
      topic_id: 'topic-1',
      status: 'unlinking',
    })

    await deleteTopicAlias('topic-1', page.results[0]!.id)
    expect(mockDelete).toHaveBeenCalledWith(`/api/v1/topics/topic-1/aliases/${id}`)
  })

  it('links a topic alias', async () => {
    mockPost.mockResolvedValueOnce(undefined)

    await expect(linkTopicAlias('topic-1', 'alias-id')).resolves.toBeUndefined()
    expect(mockPost).toHaveBeenCalledWith('/api/v1/topics/topic-1/aliases/alias-id', {})
  })

  it('unlinks a topic alias', async () => {
    mockDelete.mockResolvedValueOnce(undefined)

    await expect(unlinkTopicAlias('topic-1', 'alias-id')).resolves.toBeUndefined()
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/topics/topic-1/aliases/alias-id')
  })

  it('fetches topic aliases without pagination options', async () => {
    const response = {
      results: [{ id: 'alias-id-one', alias: 'alias-one', topic_id: 'topic-1' }],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    }
    mockGet.mockResolvedValueOnce(response)

    const result = await fetchTopicAliases('topic-1')

    expect(mockGet).toHaveBeenCalledWith('/api/v1/topics/topic-1/aliases', {
      searchParams: { after: undefined, limit: undefined },
    })
    expect(result).toEqual(response)
  })

  it('fetches topic aliases with cursor pagination options', async () => {
    const response = {
      results: [{ id: 'alias-id-two', alias: 'alias-two', topic_id: 'topic-1' }],
      page_info: { has_next_page: true, end_cursor: 'cursor-2', start_cursor: 'cursor-2' },
    }
    mockGet.mockResolvedValueOnce(response)

    const result = await fetchTopicAliases('topic-1', { after: 'cursor-1', limit: 10 })

    expect(mockGet).toHaveBeenCalledWith('/api/v1/topics/topic-1/aliases', {
      searchParams: { after: 'cursor-1', limit: 10 },
    })
    expect(result).toEqual(response)
  })
})
