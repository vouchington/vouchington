import '@/test-helpers/i18n/mock-json-messages'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { fetchTopicFollowContext } from '@/lib/api/client/topics'
import type { TopicFollowContextResponseBody } from '@/types/api-responses'
import { TopicFollowerSection } from '../topic-follower-section'

vi.mock(import('@/lib/api/client/topics'), async importOriginal => ({
  ...(await importOriginal()),
  fetchTopicFollowContext: vi.fn<VitestLooseMock>(),
}))

describe('TopicFollowerSection', () => {
  it('keeps the focus in the section after the last page', async () => {
    vi.mocked(fetchTopicFollowContext).mockResolvedValue({
      following_topic_followers: { total: 0, users: [], next_cursor: null },
    } as unknown as TopicFollowContextResponseBody)
    render(
      <TopicFollowerSection
        topicId='topic-1'
        title='Followers you know'
        initialPage={{ total: 0, users: [], next_cursor: 'cursor-1' }}
      />,
    )

    const button = screen.getByRole('button', { name: 'Keep looking' })
    act(() => button.focus())
    fireEvent.click(button)

    await waitFor(() => expect(button).not.toBeInTheDocument())
    expect(screen.getByText('End of list')).toHaveFocus()
  })
})
