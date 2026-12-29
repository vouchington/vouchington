import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CommunityApplicationQuestion } from '@/types/api-responses'
import { ApplicationForm } from '../application-form'

const { mockApplyToCommunity } = vi.hoisted(() => ({
  mockApplyToCommunity: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client'), () => ({
  applyToCommunity: mockApplyToCommunity,
}))

const WHY_JOIN = [
  { id: 'q1', question: 'Why join?', field_type: 'short_text', required: false, options: null },
] as unknown as CommunityApplicationQuestion[]

describe('ApplicationForm while the application is sending', () => {
  it('locks the answers and message and keeps them after a failure', async () => {
    const send = Promise.withResolvers<never>()
    mockApplyToCommunity.mockReturnValueOnce(send.promise)
    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={WHY_JOIN}
      />,
    )
    const answer = screen.getByLabelText(/why join/i)
    const message = screen.getByLabelText(/message/i)
    fireEvent.change(answer, { target: { value: 'Coffee' } })
    fireEvent.change(message, { target: { value: 'Typed before sending' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }))

    await waitFor(() => expect(message).toBeDisabled())
    expect(answer).toBeDisabled()

    send.reject(new ApiError('Internal Server Error', 500))
    await waitFor(() => expect(message).toBeEnabled())
    expect(answer).toBeEnabled()
    expect(answer).toHaveValue('Coffee')
    expect(message).toHaveValue('Typed before sending')
  })
})
