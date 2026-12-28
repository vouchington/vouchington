import { ApiError } from '@vouchington/api-client'
import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommunityApplicationQuestion } from '@/types/api-responses'
import {
  expectInputEnterSubmits,
  expectTextareaCmdEnterSubmits,
} from '@/test-helpers/form-keyboard'
import { ApplicationForm } from '../application-form'

const mockRouterPush = vi.fn<VitestLooseMock>()

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({
        push: mockRouterPush,
      }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client'), () => ({
  applyToCommunity: vi.fn<VitestLooseMock>(),
}))

import { applyToCommunity } from '@/lib/api/client'

const mockApplyToCommunity = vi.mocked(applyToCommunity)

const WHY_JOIN = [
  { id: 'q1', question: 'Why join?', field_type: 'short_text', required: false, options: null },
] as unknown as import('@/types/api-responses').CommunityApplicationQuestion[]

describe('ApplicationForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps the submit button disabled after success while routing', async () => {
    mockApplyToCommunity.mockResolvedValue(undefined)

    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={[]}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Apply to Join' }))

    await waitFor(() => {
      expect(mockApplyToCommunity).toHaveBeenCalledWith('test-community', 'original', {}, undefined)
      expect(mockRouterPush).toHaveBeenCalledWith('/communities/test-community')
    })

    expect(screen.getByRole('button', { name: 'Submitting...' })).toBeDisabled()
  })

  it('explains a changed address without navigating or clearing the message', async () => {
    mockApplyToCommunity.mockRejectedValueOnce(
      new ApiError('conflict', 409, {
        code: 'COMMUNITY_APPLICATION_RECIPIENT_CHANGED',
      }),
    )
    render(
      <ApplicationForm
        communitySlug='test-community'
        communityId='original'
        questions={[]}
      />,
    )
    const message = screen.getByLabelText(/message/i)
    fireEvent.change(message, { target: { value: 'Private message' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Join' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /This address now belongs to another community/,
    )
    expect(message).toHaveValue('Private message')
    expect(mockRouterPush).not.toHaveBeenCalled()
  })

  it.each([
    [500, 'Internal Server Error', 'Failed to submit application'],
    [422, 'Answer is too long', 'Answer is too long'],
  ])('shows the right message when the server answers %i', async (status, reason, shown) => {
    mockApplyToCommunity.mockRejectedValueOnce(new ApiError(reason, status))
    render(
      <ApplicationForm
        communitySlug='test-community'
        communityId='original'
        questions={[]}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Join' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(shown)
    expect(mockRouterPush).not.toHaveBeenCalled()
  })

  it('announces a failed submission of a form with questions', async () => {
    mockApplyToCommunity.mockRejectedValueOnce(new ApiError('Answer is too long', 422))
    render(
      <ApplicationForm
        communitySlug='test-community'
        communityId='original'
        questions={WHY_JOIN}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Answer is too long')
  })

  it('renders message textarea when there are no questions', () => {
    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={[]}
      />,
    )
    expect(screen.getByLabelText(/message/i)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/tell us why you want to join/i)).toBeInTheDocument()
  })

  it('renders message textarea alongside questions', () => {
    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={WHY_JOIN}
      />,
    )
    expect(screen.getByLabelText(/message/i)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/anything else/i)).toBeInTheDocument()
  })

  it('submits message with answers', async () => {
    mockApplyToCommunity.mockResolvedValue(undefined)

    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={[]}
      />,
    )

    const textarea = screen.getByPlaceholderText(/tell us why you want to join/i)
    fireEvent.change(textarea, { target: { value: 'I want to learn' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Join' }))

    await waitFor(() => {
      expect(mockApplyToCommunity).toHaveBeenCalledWith(
        'test-community',
        'original',
        {},
        'I want to learn',
      )
    })
  })

  it('submits when Enter is pressed in a short-text input', async () => {
    mockApplyToCommunity.mockResolvedValue(undefined)
    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={
          [
            {
              id: 'q1',
              question: 'Why join?',
              field_type: 'short_text',
              required: true,
              options: null,
            },
          ] as unknown as CommunityApplicationQuestion[]
        }
      />,
    )
    const input = screen.getByLabelText(/why join/i) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'because' } })
    void expectInputEnterSubmits({ input, onSubmit: mockApplyToCommunity })
    await waitFor(() => {
      expect(mockApplyToCommunity).toHaveBeenCalledWith(
        'test-community',
        'original',
        { q1: 'because' },
        undefined,
      )
    })
  })

  it('submits message typed in the "Anything else" textarea when questions are present', async () => {
    mockApplyToCommunity.mockResolvedValue(undefined)

    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={
          [
            {
              id: 'q1',
              question: 'Why join?',
              field_type: 'short_text',
              required: false,
              options: null,
            },
          ] as unknown as CommunityApplicationQuestion[]
        }
      />,
    )

    const messageTextarea = screen.getByPlaceholderText(/anything else/i)
    fireEvent.change(messageTextarea, { target: { value: 'Extra context' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }))

    await waitFor(() => {
      expect(mockApplyToCommunity).toHaveBeenCalledWith(
        'test-community',
        'original',
        {},
        'Extra context',
      )
    })
  })

  it('Cmd+Enter and Ctrl+Enter submit from a long-text textarea; plain Enter does not', () => {
    render(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={
          [
            {
              id: 'q1',
              question: 'Tell us more',
              field_type: 'long_text',
              required: false,
              options: null,
            },
          ] as unknown as CommunityApplicationQuestion[]
        }
      />,
    )
    const textarea = screen.getByLabelText(/tell us more/i) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'long answer' } })
    const onSubmit = vi.fn<VitestLooseMock>()
    textarea.form!.addEventListener('submit', onSubmit)
    expectTextareaCmdEnterSubmits({ textarea, onSubmit })
  })

  it('asks before leaving only once something is typed', () => {
    renderWithSiteLink(
      <ApplicationForm
        communityId='original'
        communitySlug='test-community'
        questions={[]}
      />,
    )
    expect(askedBeforeLeaving()).toBe(false)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } })
    expect(askedBeforeLeaving()).toBe(true)
  })

  it.each([
    { field_type: 'short_text', role: 'textbox' },
    { field_type: 'multi_select', role: 'checkbox' },
    { field_type: 'checkbox', role: 'checkbox' },
  ] as const)('stops asking once a $field_type answer is cleared', ({ field_type, role }) => {
    renderWithSiteLink(
      <ApplicationForm
        communitySlug='test-community'
        communityId='community-1'
        questions={
          [
            { id: 'q1', field_type, question: 'Why?', options: ['Coffee'], is_required: false },
          ] as unknown as CommunityApplicationQuestion[]
        }
      />,
    )
    const field = screen.getAllByRole(role)[0]!
    const toggle = (value: string) =>
      role === 'checkbox' ? fireEvent.click(field) : fireEvent.change(field, { target: { value } })
    toggle('Hello')
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    toggle('')
    expect(askedBeforeLeaving()).toBe(false)
  })
})
