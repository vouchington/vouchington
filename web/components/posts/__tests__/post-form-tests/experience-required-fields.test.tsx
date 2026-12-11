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

async function chooseResult() {
  fireEvent.click(screen.getByTestId('credit-card-result-trigger'))
  fireEvent.click(await screen.findByRole('option', { name: 'Approved' }))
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

  it('blocks submit and marks the empty required fields inline', async () => {
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
      />,
    )
    fillContent()
    fireEvent.click(screen.getByText('Post'))

    expect(await screen.findByText('Choose a result.')).toBeInTheDocument()
    expect(screen.getByText('Choose your credit score range.')).toBeInTheDocument()
    expect(screen.queryByText('Choose a credit card.')).toBeNull()
    expect(screen.getByTestId('credit-card-result-trigger').getAttribute('aria-invalid')).toBe(
      'true',
    )
    expect(mockCreatePost).not.toHaveBeenCalled()
    expect(mockToastError).not.toHaveBeenCalled()
  })

  it('marks a missing card as required too', async () => {
    render(<PostForm postType='experience' />)
    fillContent()
    // Choose the category so the card, result and credit score fields render.
    fireEvent.click(screen.getByTestId('experience-template-key-trigger'))
    fireEvent.click(await screen.findByTestId('experience-template-key-option-credit-card'))
    fireEvent.click(screen.getByText('Post'))

    expect(await screen.findByText('Choose a credit card.')).toBeInTheDocument()
    expect(document.getElementById('dp-cc-topic')?.getAttribute('aria-invalid')).toBe('true')
    expect(mockCreatePost).not.toHaveBeenCalled()
  })

  it('clears a field error once the field is filled', async () => {
    render(
      <PostForm
        postType='experience'
        initialExperienceTopic={cardTopic}
      />,
    )
    fillContent()
    fireEvent.click(screen.getByText('Post'))
    expect(await screen.findByText('Choose a result.')).toBeInTheDocument()

    await chooseResult()

    await waitFor(() => {
      expect(screen.queryByText('Choose a result.')).toBeNull()
    })
    expect(screen.getByText('Choose your credit score range.')).toBeInTheDocument()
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
    await chooseResult()
    fireEvent.click(screen.getByText('Post'))

    expect(await screen.findByText('Choose a result.')).toBeInTheDocument()
    expect(mockCreatePost).toHaveBeenCalledTimes(1)
    expect(mockToastError).not.toHaveBeenCalled()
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
    await chooseResult()
    fireEvent.click(screen.getByText('Post'))

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        'Some details are not valid. Check the form and try again.',
      )
    })
  })
})
