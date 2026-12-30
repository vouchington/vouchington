import { validateApiResponseContract } from '@voucha/test-helpers/api-response-contract'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import { describe, expect, it } from 'vitest'
import { apiFixtureCases } from './cases.mts'

describe('native review detail fixture', () => {
  it('publishes direct links and overlapping series previews matching the post API', () => {
    const fixture = apiFixtureCases.find(c => c.id === 'native.posts.review-linked-experiences')!
    expect(fixture.consumers).toEqual(
      expect.arrayContaining(['swift-core', 'swift-ui', 'dotnet-core']),
    )
    expect(validateApiResponseContract('GET:/api/v1/posts/:idOrSlug', fixture.body)).toBeNull()
    expect(fixture.body).toMatchObject({ post: { post_type: 'review', proof_verified: true } })
    const { review_linked_experiences: links } = fixture.body as {
      review_linked_experiences: ReviewLinkedExperience[]
    }
    expect(links).toMatchObject([
      { title: 'Applied' },
      { title: '', lingua_rs_detected_language: 'ar' },
    ])
    const [first, second] = links
    expect(first!.series_preview).toEqual(second!.series_preview)
    expect(first!.series_preview).toMatchObject([
      { title: 'Followed up', slug: null },
      { id: first!.id },
      { id: second!.id },
    ])
    expect(new Set(first!.series_preview!.map(member => member.id)).size).toBe(3)
  })

  it('keeps the other anonymity out of the editable selection when clearing links', () => {
    const detail = apiFixtureCases.find(c => c.id === 'native.posts.review-editable-experiences')!
    const update = apiFixtureCases.find(c => c.id === 'native.posts.review-update-experiences')!
    expect(validateApiResponseContract('GET:/api/v1/posts/:idOrSlug', detail.body)).toBeNull()
    expect(update.body).toMatchObject({ post: { post_type: 'review', is_anonymous: false } })
    expect(detail.body).toMatchObject({
      post: {
        post_type: 'review',
        can_edit_content: true,
        is_anonymous: false,
        proof_verified: false,
      },
      review_editable_linked_experiences: [{ title: 'Applied' }],
      review_other_anonymity_experiences: [{ title: '' }],
      review_saved_experience_link_count: 2,
    })
    expect(update.path).toBe(detail.path)
    expect(update.requestBody).toMatchObject({ review_experience_ids: [] })
  })
})
