import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as topics from '@/lib/api/client/topics'
import { makeTopic } from '@/test-helpers/api-responses'
import * as loadTopicEditStateModule from '../load-topic-edit-state'
import { initialTopicEditState, type TopicEditState } from '../topic-edit-model'
import { useTopicEditPage } from '../use-topic-edit-page'

const mockLoadTopicEditState = vi.spyOn(loadTopicEditStateModule, 'loadTopicEditState')

const router = { replace: vi.fn<VitestLooseMock>() }

function makeLoadedTopicState(id: string): Partial<TopicEditState> {
  return { loading: false, topic: makeTopic({ id }) }
}

describe('useTopicEditPage initial data', () => {
  beforeEach(() => {
    mockLoadTopicEditState.mockReset()
  })

  it('saves program references on the topic and only card fields on the card', async () => {
    const topic = makeTopic({ id: 'card-1', topic_type: 'card', rewards_program_id: 'old' })
    const update = vi
      .spyOn(topics, 'updateTopic')
      .mockResolvedValueOnce({ topic: { ...topic, rewards_program_id: null } })
    const card = vi
      .spyOn(topics, 'updateTopicTypeAttributes')
      .mockResolvedValueOnce({ annual_fee: null })
    const { result } = renderHook(() =>
      useTopicEditPage('card-1', 'card', router, { topic, loading: false }),
    )
    await act(async () => {
      await result.current.handlers.handleTypeAttrSubmit({
        rewards_program_id: null,
        annual_fee: null,
      })
    })
    expect(update).toHaveBeenCalledWith('card-1', { rewards_program_id: null })
    expect(card).toHaveBeenCalledWith('card-1', 'card', { annual_fee: null })
    expect(result.current.state.typeAttributes).toMatchObject({
      rewards_program_id: null,
      annual_fee: null,
    })
  })

  it('refreshes a program changed in another tab after saving only the fee', async () => {
    const topic = makeTopic({ id: 'card-1', topic_type: 'card', rewards_program_id: 'old' })
    vi.spyOn(topics, 'updateTopicTypeAttributes').mockResolvedValueOnce({ annual_fee: null })
    vi.spyOn(topics, 'fetchTopic').mockImplementation(async id =>
      id === 'card-1'
        ? { ...topic, rewards_program_id: 'new' }
        : makeTopic({ id, name: 'New rewards' }),
    )
    const { result } = renderHook(() =>
      useTopicEditPage('card-1', 'card', router, { topic, loading: false }),
    )
    await act(async () => {
      await result.current.handlers.handleTypeAttrSubmit({ annual_fee: null })
    })
    expect(result.current.state.typeAttributes?.rewards_program_id).toBe('new')
    expect(result.current.state.typeAttributeNames.rewards_program_id).toBe('New rewards')
  })

  it('skips loading the seeded id but loads after the id changes', async () => {
    const seedData: Partial<TopicEditState> = { ...initialTopicEditState, loading: false }
    const { result, rerender } = renderHook(
      ({ id, initialData }: { id: string; initialData: Partial<TopicEditState> | undefined }) =>
        useTopicEditPage(id, 'bank-account', router, initialData),
      {
        initialProps: {
          id: 'topic-1',
          initialData: seedData as Partial<TopicEditState> | undefined,
        },
      },
    )

    rerender({ id: 'topic-1', initialData: undefined })

    expect(mockLoadTopicEditState).not.toHaveBeenCalled()

    mockLoadTopicEditState.mockResolvedValueOnce(makeLoadedTopicState('topic-2'))
    rerender({ id: 'topic-2', initialData: undefined })

    await waitFor(() => expect(result.current.state.topic?.id).toBe('topic-2'))

    mockLoadTopicEditState.mockResolvedValueOnce(makeLoadedTopicState('topic-1'))
    rerender({ id: 'topic-1', initialData: undefined })

    await waitFor(() => expect(result.current.state.topic?.id).toBe('topic-1'))
    expect(mockLoadTopicEditState).toHaveBeenNthCalledWith(2, 'topic-1', 'Failed to load topic')
  })

  it('reloads for a new id and ignores the stale prior load', async () => {
    let resolveFirstLoad!: (value: Partial<TopicEditState>) => void
    mockLoadTopicEditState
      .mockReturnValueOnce(
        new Promise(resolve => {
          resolveFirstLoad = resolve
        }),
      )
      .mockResolvedValueOnce(makeLoadedTopicState('topic-2'))

    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useTopicEditPage(id, 'bank-account', router),
      { initialProps: { id: 'topic-1' } },
    )
    rerender({ id: 'topic-2' })

    await waitFor(() => expect(result.current.state.topic?.id).toBe('topic-2'))
    await act(async () => resolveFirstLoad(makeLoadedTopicState('topic-1')))

    expect(mockLoadTopicEditState).toHaveBeenNthCalledWith(1, 'topic-1', 'Failed to load topic')
    expect(mockLoadTopicEditState).toHaveBeenNthCalledWith(2, 'topic-2', 'Failed to load topic')
    expect(result.current.state.topic?.id).toBe('topic-2')
  })
})
