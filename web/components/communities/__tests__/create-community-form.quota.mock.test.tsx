import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { CreateCommunityForm } from '../create-community-form'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client'), () => ({
  createCommunity: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/availability'), () => ({
  checkAvailability: vi.fn<VitestLooseMock>(),
}))

import { createCommunity } from '@/lib/api/client'
import { checkAvailability } from '@/lib/api/client/availability'

const mockCreateCommunity = vi.mocked(createCommunity)
const mockCheckAvailability = vi.mocked(checkAvailability)

describe('CreateCommunityForm — quota alert', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockCheckAvailability.mockResolvedValue({ available: true, conflict: null })
  })

  it('shows inline retry time and /plans link on 429 CONTRIBUTION_QUOTA_EXCEEDED', async () => {
    mockCreateCommunity.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 3_600,
        can_upgrade: true,
      }),
    )

    render(<CreateCommunityForm />)
    fireEvent.change(screen.getByLabelText('Community Name'), {
      target: { value: 'My New Community' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create Community' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the community creation limit. You can try again in 1 hour.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
  })
})
