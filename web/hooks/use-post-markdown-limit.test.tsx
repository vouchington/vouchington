import type { ReactNode } from 'react'
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ContentLimitsProvider } from '@/components/content-limits/content-limits-provider'
import { usePostMarkdownLimit } from './use-post-markdown-limit'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'

function wrapper({ children }: { children: ReactNode }) {
  return (
    <ContentLimitsProvider
      limits={{
        post_images_max: 20,
        post_markdown_max_length: 4,
        review_experience_links_max_items: 20,
        copyright_claimant_targets_max: 20,
        follower_distribution_recipients_max: 100,
        reader: DEFAULT_READER_LIMITS,
      }}
    >
      {children}
    </ContentLimitsProvider>
  )
}

describe('usePostMarkdownLimit', () => {
  it('counts trailing whitespace, which the server counts too', () => {
    const { result } = renderHook(() => usePostMarkdownLimit('text\n'), { wrapper })
    expect(result.current).toEqual({ max: 4, isTooLong: true })
  })

  it('exempts saved text that did not change', () => {
    const { result } = renderHook(() => usePostMarkdownLimit('longer', 'longer'), { wrapper })
    expect(result.current).toEqual({ max: undefined, isTooLong: false })
  })
})
