import {
  makeRecommendationPost,
  mockUpdateTopicRecommendation,
  mockCreateTopicRecommendation,
  mockFetchTopicRecommendationDuplicates,
  mockRouterPush,
} from '@/test-helpers/components/topic-recommendations/topic-recommendation-form.mock-support'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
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

  it('warns after an edit fails and stops after accepting the returned recommendation', async () => {
    mockUpdateTopicRecommendation
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValueOnce(makeTopicRecommendationMutationResponse())
    renderWithSiteLink(<TopicRecommendationForm recommendation={makeRecommendationPost()} />)
    typeInto('Proposed Topic Title', 'Edited topic')
    const button = screen.getByRole('button', { name: 'Save Recommendation' })
    await act(async () => {
      fireEvent.click(button)
    })
    expect(asksThenStays()).toBe(true)
    await act(async () => {
      fireEvent.click(button)
    })
    expect(screen.getByLabelText('Proposed Topic Title')).toHaveValue('Topic')
    expect(asksThenStays()).toBe(false)
  })

  it('does not ask once a typed title is erased along with the slug made from it', () => {
    renderWithSiteLink(<TopicRecommendationForm />)
    typeInto('Proposed Topic Title', 'Test Topic')
    expect(asksThenStays()).toBe(true)
    typeInto('Proposed Topic Title', '')
    expect(screen.getByRole('textbox', { name: 'Proposed Topic Slug' })).toHaveValue('')
    expect(asksThenStays()).toBe(false)
    typeInto('Proposed Topic Slug', 'my-slug')
    expect(asksThenStays()).toBe(true)
    typeInto('Proposed Topic Slug', '')
    expect(asksThenStays()).toBe(false)
  })
})
