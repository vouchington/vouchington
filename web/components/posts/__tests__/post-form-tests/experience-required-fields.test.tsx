import {
  mockCreatePost,
  mockToastError,
} from '@/test-helpers/components/posts/post-form.mock-support'

import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import type { FinancialProfile } from '@/types/my'
import { PostForm } from '../../post-form'

const cardTopic = { id: 'card-1', name: 'Test Card', vertical: 'credit_card' as const }
const profile = { currency: 'usd', credit_score_range: '740-799' } as FinancialProfile

function fillContent() {
  fireEvent.change(screen.getByPlaceholderText('Write your post...'), {
    target: { value: 'Applied last week' },
  })
}

function selectAttempt() {
  fireEvent.change(screen.getByLabelText('Attempt'), { target: { value: 'apply' } })
}

function fillRequiredFields() {
  selectAttempt()
  fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'approved' } })
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-01' } })
}

describe('PostForm experience required fields', () => {
  beforeEach(() => {
    mockCreatePost.mockReset()
    mockToastError.mockClear()
  })

  it('offers optional proof on a new experience', () => {
    render(<PostForm postType='experience' />)
    expect(screen.getByLabelText(/optional proof/i)).toBeInTheDocument()
  })

  it('requires an attempt, outcome and date on a templated topic', () => {
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
      />,
    )

    expect(screen.getByLabelText('Attempt')).toBeRequired()
    expect(screen.getByLabelText('Outcome')).toBeDisabled()
    selectAttempt()
    expect(screen.getByLabelText('Outcome')).toBeRequired()
    expect(screen.getByLabelText('Date')).toBeRequired()
  })

  it('marks a missing primary topic inline and blocks the request', async () => {
    render(<PostForm postType='experience' />)
    fillContent()
    fireEvent.click(screen.getByText('Post'))

    expect(await screen.findByText('Select a primary topic.')).toBeInTheDocument()
    expect(document.getElementById('experience-primary-topic')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    expect(mockCreatePost).not.toHaveBeenCalled()
  })

  it('shows a field the API names inline, never the validator text', async () => {
    mockCreatePost.mockRejectedValue(
      new ApiError("structured_data must have required property 'result'", 422, {
        code: 'STRUCTURED_DATA_FIELD_REQUIRED',
        field: 'result',
        message: "structured_data must have required property 'result'",
      }),
    )
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        userFinancialProfile={profile}
      />,
    )
    fillContent()
    fillRequiredFields()
    fireEvent.click(screen.getByText('Post'))

    expect(await screen.findByText('Choose a result.')).toBeInTheDocument()
    expect(mockCreatePost).toHaveBeenCalledTimes(1)
    expect(mockToastError).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'denied' } })
    expect(screen.queryByText('Choose a result.')).toBeNull()
  })

  it('toasts catalog copy for a rejected field the form does not mark', async () => {
    mockCreatePost.mockRejectedValue(
      new ApiError('structured_data.stated_income_range must be null', 422, {
        code: 'STRUCTURED_DATA_INVALID',
        field: 'stated_income_range',
        message: 'structured_data.stated_income_range must be null',
      }),
    )
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
        userFinancialProfile={profile}
      />,
    )
    fillContent()
    fillRequiredFields()
    fireEvent.click(screen.getByText('Post'))

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        'Some details are not valid. Check the form and try again.',
      )
    })
  })
})
