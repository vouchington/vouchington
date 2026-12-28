import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PublicLandingPageHeader } from '../public-landing-page-header'
import '@/test-helpers/components/shared/markdown-highlighter.mock-support'

const mockImage = vi.hoisted(() => vi.fn<VitestLooseMock>().mockReturnValue(null))

vi.mock(import('@/components/shared/proxied-image'), () => ({ ProxiedImage: mockImage }))

describe('PublicLandingPageHeader', () => {
  it('preloads the profile image', () => {
    render(
      <PublicLandingPageHeader
        canonicalHref='/user/alex'
        displayName='Alex'
        profileImagePath='/images/alex'
        title='Links'
        username='alex'
      />,
    )

    expect(mockImage.mock.calls.at(-1)?.[0]).toMatchObject({
      src: '/images/alex',
      preload: true,
    })
  })

  it('marks the landing-page bio with the detected content language', () => {
    const { container } = render(
      <PublicLandingPageHeader
        canonicalHref='/user/alex'
        displayName='Alex'
        profileImagePath={null}
        title='Links'
        userBioHtml='<p>Bonjour</p>'
        detectedLanguage='fr-CA'
        username='alex'
      />,
    )

    const bio = container.querySelector('[lang]')
    expect(bio).toHaveAttribute('lang', 'fr')
    expect(bio).toHaveAttribute('dir', 'ltr')
    expect(bio).toHaveTextContent('Bonjour')
  })

  it('marks the landing-page bio with an empty lang when detection is absent', () => {
    const { container } = render(
      <PublicLandingPageHeader
        canonicalHref='/user/alex'
        displayName='Alex'
        profileImagePath={null}
        title='Links'
        userBioHtml='<p>Hello</p>'
        detectedLanguage={null}
        username='alex'
      />,
    )

    expect(container.querySelector('[lang]')).toHaveAttribute('lang', '')
    expect(container.querySelector('[lang]')).toHaveAttribute('dir', 'auto')
  })

  it('renders the bio HTML with the profile link handling', async () => {
    render(
      <PublicLandingPageHeader
        canonicalHref='/user/alex'
        displayName='Alex'
        profileImagePath={null}
        title='Links'
        userBioHtml='<p><strong>Hello</strong> <a href="https://example.com/me" rel="nofollow ugc noopener">site</a></p>'
        username='alex'
      />,
    )

    expect(screen.getByText('Hello').tagName).toBe('STRONG')
    const link = screen.getByRole('link', { name: 'site' })
    expect(link).toHaveAttribute('rel', 'nofollow ugc noopener')
    await waitFor(() => expect(link.getAttribute('href')).toContain('utm_source='))
  })
})
