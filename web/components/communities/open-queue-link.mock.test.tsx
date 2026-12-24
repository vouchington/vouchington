import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { nextLinkNavigateMockModule } from '@/test-helpers/next-link-navigate-mock'

vi.mock(import('next/link'), () => nextLinkNavigateMockModule)

import { usePostsQueueTabRequest } from './mod-queue-tab-request'
import { OpenQueueLink } from './open-queue-link'

describe('OpenQueueLink', () => {
  it('asks only its own community queue for the Posts tab', () => {
    const ownQueue = vi.fn<() => void>()
    const otherQueue = vi.fn<() => void>()
    renderHook(() => usePostsQueueTabRequest('credit-cards', ownQueue))
    renderHook(() => usePostsQueueTabRequest('travel', otherQueue))
    render(
      <OpenQueueLink
        communitySlug='credit-cards'
        label='Open queue'
        onOpen={() => {}}
      />,
    )

    fireEvent.click(screen.getByRole('link', { name: 'Open queue' }))

    expect(ownQueue).toHaveBeenCalledOnce()
    expect(otherQueue).not.toHaveBeenCalled()
  })
})
