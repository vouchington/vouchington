import { describe, expect, it } from 'vitest'
import type { Post } from '../types.mts'
import { hasModeratedContentChange } from './moderated-content-change.mts'

const post = {
  title: 'Title',
  markdown: 'Body',
  ai_summary_markdown: null,
  structured_data: { outcome: 'approved', rating: 4 },
} as unknown as Post

describe('hasModeratedContentChange', () => {
  it.each([
    ['only the link', { url_id: '00000000-0000-7000-8000-000000000001' }],
    ['the same title and text', { title: 'Title', markdown: 'Body' }],
    ['the same structured data', { structured_data: { rating: 4, outcome: 'approved' } }],
  ])('keeps the decision for %s', (_label, changes) => {
    expect(hasModeratedContentChange(post, changes)).toBe(false)
  })

  it.each([
    ['the title', { title: 'Other' }],
    ['the text', { markdown: 'Other' }],
    ['the experience template', { experience_template_key: 'other' }],
    ['the AI summary', { ai_summary_markdown: 'Summary' }],
    // Published, but outside the moderation digest.
    ['a structured value', { structured_data: { outcome: 'approved', rating: 5 } }],
    ['text with the link', { markdown: 'Other', url_id: '00000000-0000-7000-8000-000000000001' }],
  ])('asks again for a change to %s', (_label, changes) => {
    expect(hasModeratedContentChange(post, changes)).toBe(true)
  })

  it('keeps the decision when a resend leaves out the stored day precision and null fields', () => {
    const dated = {
      structured_data: { application_date: '2026-01-02', occurred_precision: 'day' },
    } as unknown as Post
    const resent = { structured_data: { application_date: '2026-01-02', attempt: null } }

    expect(hasModeratedContentChange(dated, resent as never)).toBe(false)
  })
})
