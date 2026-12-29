import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as topics from '@/lib/api/client/topics'
import * as feedback from '@/lib/on-error'
import { makeTopic, makeTopicsSearchResponse } from '@/test-helpers/api-responses'
import { BehaviorClient } from '../behavior-client'

async function changeProgram() {
  const status = makeTopic({
    id: 'status',
    topic_type: 'rewards_program_status',
    rewards_program_id: 'old',
  })
  const program = makeTopic({ id: 'new', name: 'Summit Rewards', topic_type: 'rewards_program' })
  const replacement = makeTopic({
    id: 'replacement',
    name: 'Summit Lifetime Gold',
    topic_type: 'rewards_program_status',
    rewards_program_id: program.id,
  })
  vi.spyOn(feedback, 'default').mockReturnValue('')
  vi.spyOn(topics, 'fetchTopics')
    .mockResolvedValueOnce(makeTopicsSearchResponse({ topics: [program] }))
    .mockResolvedValueOnce(makeTopicsSearchResponse({ topics: [replacement] }))
  vi.spyOn(topics, 'fetchTopic').mockImplementation(async id =>
    id === program.id ? program : replacement,
  )
  const update = vi
    .spyOn(topics, 'updateTopic')
    .mockResolvedValue({ topic: { ...status, rewards_program_id: program.id } })
  const patch = vi
    .spyOn(topics, 'updateTopicTypeAttributes')
    .mockRejectedValueOnce(new Error('Save failed'))
    .mockResolvedValueOnce({ lifetime_version_id: replacement.id })
  const refresh = vi
    .spyOn(topics, 'getTopicTypeAttributes')
    .mockResolvedValue({ lifetime_version_id: null })
  render(
    <BehaviorClient
      id={status.id}
      topicType='rewards-program-status'
      initialData={{
        loading: false,
        topic: status,
        typeAttributes: { rewards_program_id: 'old', lifetime_version_id: 'prior' },
        typeAttributeNames: {
          rewards_program_id: 'Valley Rewards',
          lifetime_version_id: 'Valley Lifetime Gold',
        },
      }}
    />,
  )

  fireEvent.change(screen.getByDisplayValue('Valley Rewards'), { target: { value: 'Summit' } })
  fireEvent.click(await screen.findByText(program.name))
  const save = screen.getByRole('button', { name: /save type attributes/i })
  async function savePartially() {
    fireEvent.click(save)
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(save).toBeEnabled())
  }
  return { status, replacement, save, savePartially, update, patch }
}

describe('status lifetime after a partial save', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('clears the saved lifetime when there is no replacement draft', async () => {
    const { savePartially } = await changeProgram()
    expect(screen.getByLabelText(/search lifetime version/i)).toHaveValue('Valley Lifetime Gold')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '7' } })
    await savePartially()
    expect(screen.getByLabelText(/search lifetime version/i)).toHaveValue('')
  })

  it('keeps the replacement lifetime visible and retries its ID after a partial save', async () => {
    const { status, replacement, save, savePartially, update, patch } = await changeProgram()
    const lifetime = screen.getByDisplayValue('Valley Lifetime Gold')
    fireEvent.change(lifetime, { target: { value: 'Gold' } })
    fireEvent.click(await screen.findByText(replacement.name))
    expect(lifetime).toHaveValue(replacement.name)
    await savePartially()
    expect(screen.getByLabelText(/search lifetime version/i)).toHaveValue(replacement.name)
    fireEvent.click(save)
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2))
    expect(update).toHaveBeenCalledTimes(1)
    expect(patch).toHaveBeenLastCalledWith(status.id, 'rewards-program-status', {
      lifetime_version_id: replacement.id,
    })
  })
})
