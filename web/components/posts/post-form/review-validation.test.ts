import { describe, expect, it } from 'vitest'
import { validatePostForm } from './review-validation'

describe('post title limit', () => {
  it('allows 255 Unicode code points and blocks a longer title before submission', () => {
    const input = {
      titleLimitMessage: 'Title limit',
      isSubmitting: false,
      isUploading: false,
      markdown: 'Body',
      postType: 'discussion' as const,
      reviewContentValid: true,
      reviewTopics: [],
    }
    const title = '😀'.repeat(255)
    expect(validatePostForm({ ...input, title })).toBe(true)
    expect(validatePostForm({ ...input, title: `${title}a` })).toBe(false)
  })
})
