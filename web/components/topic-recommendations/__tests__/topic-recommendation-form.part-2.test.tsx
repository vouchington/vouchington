import {
  mockCreateTopicRecommendation,
  mockFetchTopicRecommendationDuplicates,
  mockOnError,
} from '@/test-helpers/components/topic-recommendations/topic-recommendation-form.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TopicRecommendationForm } from '../topic-recommendation-form'
import { ApiError } from '@vouchington/api-client'

describe('TopicRecommendationForm', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockFetchTopicRecommendationDuplicates.mockResolvedValue({
      exact_topic: null,
      pending_recommendations: [],
      similar_topics: [],
    })
  })

  function fillRequiredFields() {
    fireEvent.change(screen.getByLabelText('Proposed Topic Title'), {
      target: { value: 'Test Topic' },
    })
    fireEvent.change(screen.getByLabelText('Proposed Topic Slug'), {
      target: { value: 'test-topic' },
    })
    fireEvent.change(screen.getByLabelText('Why should this topic exist?'), {
      target: { value: 'It fills a gap in the topic catalog.' },
    })
  }

  it('rejects whitespace-only topic title and slug before calling the API', async () => {
    render(<TopicRecommendationForm />)

    fireEvent.change(screen.getByLabelText('Proposed Topic Title'), {
      target: { value: '   ' },
    })
    fireEvent.change(screen.getByLabelText('Proposed Topic Slug'), {
      target: { value: '   ' },
    })
    fireEvent.change(screen.getByLabelText('Why should this topic exist?'), {
      target: { value: 'Still has rationale' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Submit Recommendation' }))

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalled()
    })
    expect(mockCreateTopicRecommendation).not.toHaveBeenCalled()
  })

  it('opens the username dialog instead of showing a toast on IDENTITY_REQUIRED', async () => {
    mockCreateTopicRecommendation.mockRejectedValueOnce(
      new ApiError('An identity is required to create posts', 403, {
        code: 'IDENTITY_REQUIRED',
        message: 'An identity is required to create posts',
      }),
    )

    render(<TopicRecommendationForm />)
    fillRequiredFields()
    fireEvent.click(screen.getByRole('button', { name: 'Submit Recommendation' }))

    await waitFor(() => {
      expect(
        screen.getByRole('dialog', { name: /create a username to continue posting/i }),
      ).toBeInTheDocument()
    })

    // The button must not stay stuck on "Saving..." behind the dialog
    expect(
      screen.getByRole('button', { name: 'Submit Recommendation', hidden: true }),
    ).toBeEnabled()

    // No error toast for IDENTITY_REQUIRED
    expect(mockOnError).not.toHaveBeenCalled()
  })

  it('shows an error toast and resets the Turnstile token on a non-identity create failure', async () => {
    mockCreateTopicRecommendation.mockRejectedValueOnce(new Error('Server exploded'))

    render(<TopicRecommendationForm />)
    fillRequiredFields()
    fireEvent.click(screen.getByRole('button', { name: 'Submit Recommendation' }))
    expect(screen.getByLabelText('Proposed Topic Title')).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalled()
    })
    expect(screen.getByLabelText('Proposed Topic Title')).not.toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    // The submit button re-enables (isSubmitting reset) so the user can retry.
    expect(screen.getByRole('button', { name: 'Submit Recommendation' })).not.toBeDisabled()
  })

  it('shows inline retry time and /plans link on 429 quota error without calling onError', async () => {
    mockCreateTopicRecommendation.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 1_200,
        can_upgrade: true,
      }),
    )

    render(<TopicRecommendationForm />)
    fillRequiredFields()
    fireEvent.click(screen.getByRole('button', { name: 'Submit Recommendation' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the posting limit. You can try again in 20 minutes.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
    expect(mockOnError).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Submit Recommendation' })).not.toBeDisabled()
  })
})
