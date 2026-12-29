import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { createTopic } from '@/lib/api/client/topics'
import CreateTopicPage from '../create-topic-client'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/navigation/use-resolved-breadcrumbs'), () => ({
  useResolvedBreadcrumbs: () => [],
}))
vi.mock(import('@/lib/api/client/topics'), () => ({ createTopic: vi.fn<VitestLooseMock>() }))

const mockNav = createNavMock()

describe('CreateTopicPage with an unsent topic', () => {
  it('asks until the fields are cleared or the topic is created', async () => {
    vi.mocked(createTopic).mockResolvedValue({
      topic: { id: 'topic-1', topic_type: 'topic' },
    } as never)
    renderWithSiteLink(<CreateTopicPage />)
    expect(asksThenStays()).toBe(false)
    typeInto('Description (Markdown)', 'About')
    expect(asksThenStays()).toBe(true)
    typeInto('Description (Markdown)', '')
    expect(asksThenStays()).toBe(false)
    typeInto(/hostname/i, 'example.com')
    expect(asksThenStays()).toBe(true)
    typeInto('Name', 'Test Topic')
    fireEvent.click(screen.getByRole('button', { name: 'Create Topic' }))
    await waitFor(() => expect(mockNav.push).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })
})
