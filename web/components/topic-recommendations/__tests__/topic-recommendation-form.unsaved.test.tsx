import {
  mockCreateTopicRecommendation,
  mockFetchTopicRecommendationDuplicates,
  mockRouterPush,
} from '@/test-helpers/components/topic-recommendations/topic-recommendation-form.mock-support'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { makeTopicRecommendationMutationResponse } from '@/test-helpers/api-responses'
import { TopicRecommendationForm } from '../topic-recommendation-form'

describe('TopicRecommendationForm with unsent text', () => {
  it('asks until the fields are cleared or submitted', async () => {
    mockFetchTopicRecommendationDuplicates.mockResolvedValue({
      exact_topic: null,
      pending_recommendations: [],
      similar_topics: [],
    })
    mockCreateTopicRecommendation.mockResolvedValue(makeTopicRecommendationMutationResponse())
    renderWithSiteLink(<TopicRecommendationForm />)
    const why = 'Why should this topic exist?'
    expect(asksThenStays()).toBe(false)
    typeInto(why, 'A gap')
    expect(asksThenStays()).toBe(true)
    typeInto(why, '')
    expect(asksThenStays()).toBe(false)
    typeInto(why, 'A gap')
    typeInto('Proposed Topic Title', 'Test Topic')
    typeInto('Proposed Topic Slug', 'test-topic')
    fireEvent.click(screen.getByRole('button', { name: 'Submit Recommendation' }))
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })
})
