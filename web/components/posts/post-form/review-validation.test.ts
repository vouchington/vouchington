import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { describe, expect, it } from 'vitest'
import { validatePostForm } from './review-validation'

const t = createTranslator('en-US', enMessages)

describe('post title limit', () => {
  it('allows 255 Unicode code points and blocks a longer title before submission', () => {
    const input = {
      t,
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
