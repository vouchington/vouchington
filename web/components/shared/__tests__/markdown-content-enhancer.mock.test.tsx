import { beforeEach, describe, it, expect, vi, type Mock } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MarkdownContentEnhancer } from '../markdown-content-enhancer'
import { sanitizeHtmlFragment, type SafeHtmlFragment } from '@vouchington/html-sanitizer'

const mockImage = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(
  import('next/image'),
  () =>
    ({
      default: mockImage,
    }) as unknown as typeof import('next/image'),
)

vi.mock(import('../markdown-code-block-highlighter'), () => ({
  highlightCodeBlocks: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
}))

vi.mock(
  import('shiki'),
  () =>
    ({
      bundledLanguages: {},
      getSingletonHighlighter: vi.fn<VitestLooseMock>(),
    }) as unknown as typeof import('shiki'),
)

function getImageCalls(mock: Mock) {
  return mock.mock.calls.map((args: unknown[]) => {
    const props = args[0] as { src: string; preload?: boolean; loading?: string }
    return {
      src: props.src,
      preload: props.preload ?? false,
      loading: props.loading ?? null,
    }
  })
}

const safe = sanitizeHtmlFragment

describe('MarkdownContentEnhancer', () => {
  beforeEach(() => {
    mockImage.mockClear()
  })

  it('puts tables and code blocks in the tab order outside posts', () => {
    const html = '<table><tbody><tr><td>Cell</td></tr></tbody></table><pre><code>Code</code></pre>'
    const { container } = render(
      <MarkdownContentEnhancer
        className='markdown-content'
        features={{ utm: true }}
        html={safe(html)}
      />,
    )
    expect(container.querySelector('table')).toHaveAttribute('tabindex', '0')
    expect(container.querySelector('pre')).toHaveAttribute('tabindex', '0')
  })

  describe('utm', () => {
    it('rewrites external anchors when utm is true', async () => {
      render(
        <MarkdownContentEnhancer
          html={safe('<a href="https://example.com/path?x=1">External</a>')}
          features={{ utm: true }}
        />,
      )

      const link = screen.getByRole('link', { name: 'External' })
      expect(link).toHaveAttribute(
        'href',
        'https://example.com/path?x=1&utm_source=voucha.ai&utm_medium=referral',
      )
    })

    it('does not rewrite external anchors when utm is false', async () => {
      render(
        <MarkdownContentEnhancer
          html={safe('<a href="https://example.com/path">External</a>')}
          features={{ utm: false }}
        />,
      )

      const link = screen.getByRole('link', { name: 'External' })
      expect(link).toHaveAttribute('href', 'https://example.com/path')
    })

    it('keeps data-no-utm anchors unchanged when utm is true', async () => {
      render(
        <MarkdownContentEnhancer
          html={safe('<a href="https://example.com/path" data-no-utm>External</a>')}
          features={{ utm: true }}
        />,
      )

      const link = screen.getByRole('link', { name: 'External' })
      expect(link).toHaveAttribute('href', 'https://example.com/path')
    })
  })

  describe('eagerFirstImage', () => {
    it('restores hidden images and removes portal targets during cleanup', async () => {
      mockImage.mockReturnValue(null)
      const { unmount, container } = render(
        <MarkdownContentEnhancer
          html={safe('<img src="/images/img-1?w=640" alt="First" />')}
          features={{ images: true }}
        />,
      )
      const original = container.querySelector('img')!

      expect(original.style.display).toBe('none')
      const parent = original.parentElement!
      expect(parent.childElementCount).toBe(2)
      unmount()

      expect(original.style.display).toBe('')
      expect(parent.childElementCount).toBe(1)
    })

    it('rediscovers image portals when html changes', async () => {
      mockImage.mockReturnValue(null)
      const { rerender } = render(
        <MarkdownContentEnhancer
          html={safe('<img src="/images/a" alt="A" />')}
          features={{ images: true }}
        />,
      )
      expect(mockImage).toHaveBeenCalled()
      mockImage.mockClear()

      rerender(
        <MarkdownContentEnhancer
          html={safe('<img src="/images/b" alt="B" />')}
          features={{ images: true }}
        />,
      )

      expect(getImageCalls(mockImage).at(-1)?.src).toBe('/images/b')
    })

    it('restores the prior display style when image enhancement is disabled', async () => {
      mockImage.mockReturnValue(null)
      const html =
        '<img src="/images/a" alt="A" style="display: inline-block" />' as SafeHtmlFragment
      const { rerender, container } = render(
        <MarkdownContentEnhancer
          html={html}
          features={{ images: true }}
        />,
      )
      expect(container.querySelector('img')?.style.display).toBe('none')

      rerender(
        <MarkdownContentEnhancer
          html={html}
          features={{ images: false }}
        />,
      )

      expect(container.querySelector('img')?.style.display).toBe('inline-block')
    })

    it('first image is eager and second is lazy when eagerFirstImage=true', async () => {
      mockImage.mockReturnValue(null)
      const html =
        '<img src="/images/img-1?w=640" alt="First" /><img src="/images/img-2?w=640" alt="Second" />'

      render(
        <MarkdownContentEnhancer
          html={safe(html)}
          features={{ images: true, eagerFirstImage: true }}
        />,
      )

      // useEffect fires after first render; portals re-render the images via next/image mock
      expect(mockImage).toHaveBeenCalled()

      const calls = getImageCalls(mockImage)
      expect(calls[0]?.preload).toBe(true)
      expect(calls[0]?.loading).toBeNull()
      expect(calls[1]?.preload).toBe(false)
      expect(calls[1]?.loading).toBe('lazy')
    })

    it('appends w= to /sideload/v2/ URLs without an existing w param', async () => {
      mockImage.mockReturnValue(null)
      const html = '<img src="/sideload/v2/abc" width="800" height="600" alt="sideload" />'

      render(
        <MarkdownContentEnhancer
          html={safe(html)}
          features={{ images: true }}
        />,
      )

      expect(mockImage).toHaveBeenCalled()

      const calls = getImageCalls(mockImage)
      expect(calls[0]?.src).toBe('/sideload/v2/abc?w=800')
    })

    it('preserves an existing w= on /sideload/v2/ URLs instead of appending a second', async () => {
      mockImage.mockReturnValue(null)
      const html =
        '<img src="/sideload/v2/abc?w=1200&sig=xyz" width="800" height="600" alt="sideload" />'

      render(
        <MarkdownContentEnhancer
          html={safe(html)}
          features={{ images: true }}
        />,
      )

      expect(mockImage).toHaveBeenCalled()

      const calls = getImageCalls(mockImage)
      expect(calls[0]?.src).toBe('/sideload/v2/abc?w=1200&sig=xyz')
    })

    it('appends w= to an absolute image-origin sideload URL', async () => {
      mockImage.mockReturnValue(null)
      window.__IMAGE_ORIGIN__ = 'https://images.example.com'
      const html =
        '<img src="https://images.example.com/sideload/v2/abc?sig=xyz" width="800" height="600" alt="sideload" />'

      render(
        <MarkdownContentEnhancer
          html={safe(html)}
          features={{ images: true }}
        />,
      )

      expect(mockImage).toHaveBeenCalled()

      const calls = getImageCalls(mockImage)
      expect(calls[0]?.src).toBe('https://images.example.com/sideload/v2/abc?sig=xyz&w=800')
      delete window.__IMAGE_ORIGIN__
    })

    it('all images are lazy when eagerFirstImage is not set', async () => {
      mockImage.mockReturnValue(null)
      const html =
        '<img src="/images/img-1?w=640" alt="First" /><img src="/images/img-2?w=640" alt="Second" />'

      render(
        <MarkdownContentEnhancer
          html={safe(html)}
          features={{ images: true }}
        />,
      )

      expect(mockImage).toHaveBeenCalled()

      const calls = getImageCalls(mockImage)
      expect(calls[0]?.preload).toBe(false)
      expect(calls[0]?.loading).toBe('lazy')
      expect(calls[1]?.loading).toBe('lazy')
    })
  })
})
