import {
  baseUser,
  resetUserProfileHeaderDoubles,
} from '@/test-helpers/components/users/user-profile-header.mock-support'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { render, screen } from '@testing-library/react'

import { UserProfileHeader } from '../user-profile-header'

vi.mock(import('@/components/shared/follow-button'), () => ({
  FollowButton: () => <div data-pw='follow-button' />,
}))

describe('UserProfileHeader', () => {
  beforeEach(() => {
    resetUserProfileHeaderDoubles()
  })
  it('does not render profile links when profileLinks is undefined', () => {
    render(<UserProfileHeader user={baseUser} />)
    expect(screen.queryByTestId('user-profile-links')).toBeNull()
  })

  it('renders MarkdownContent with the given aboutHtml, line-clamp class, and UTM features', () => {
    render(
      <UserProfileHeader
        user={baseUser}
        aboutHtml='<p>Hello world</p>'
      />,
    )
    const el = screen.getByTestId('markdown-content')
    expect(el).toBeDefined()
    expect(el.getAttribute('data-html')).toBe('<p>Hello world</p>')
    expect(el.getAttribute('data-classname')).toContain('line-clamp-4')
    expect(el.getAttribute('data-features')).toBe('{"utm":true}')
    expect(el.hasAttribute('data-lang')).toBe(false)
  })

  it('marks the profile bio with the detected content language', () => {
    render(
      <UserProfileHeader
        user={{ ...baseUser, lingua_rs_detected_language: 'ar-SA' }}
        aboutHtml='<p>نبذة</p>'
      />,
    )
    expect(screen.getByTestId('markdown-content')).toHaveAttribute('data-lang', 'ar')
  })

  it('does not render MarkdownContent when aboutHtml is null', () => {
    render(
      <UserProfileHeader
        user={baseUser}
        aboutHtml={null}
      />,
    )
    expect(screen.queryByTestId('markdown-content')).toBeNull()
  })

  it('does not render MarkdownContent when aboutHtml is undefined', () => {
    render(<UserProfileHeader user={baseUser} />)
    expect(screen.queryByTestId('markdown-content')).toBeNull()
  })

  it('renders IdentityVerifiedBadge when verification_status=verified and is_verified_badge_visible=true', () => {
    render(
      <UserProfileHeader
        user={{ ...baseUser, verification_status: 'verified', is_verified_badge_visible: true }}
      />,
    )
    expect(screen.getByTestId('identity-verified-badge')).toBeInTheDocument()
  })

  it('does not render IdentityVerifiedBadge when verification_status=verified but is_verified_badge_visible=false', () => {
    render(
      <UserProfileHeader
        user={{ ...baseUser, verification_status: 'verified', is_verified_badge_visible: false }}
      />,
    )
    expect(screen.queryByTestId('identity-verified-badge')).toBeNull()
  })

  it('does not render IdentityVerifiedBadge when verification_status is not verified', () => {
    render(
      <UserProfileHeader
        user={{ ...baseUser, verification_status: 'unverified', is_verified_badge_visible: true }}
      />,
    )
    expect(screen.queryByTestId('identity-verified-badge')).toBeNull()
  })

  it('does not render IdentityVerifiedBadge when verification fields are absent', () => {
    render(<UserProfileHeader user={baseUser} />)
    expect(screen.queryByTestId('identity-verified-badge')).toBeNull()
  })

  it('renders verified_display_name when present', () => {
    render(<UserProfileHeader user={{ ...baseUser, verified_display_name: 'Alice S.' }} />)
    expect(screen.getByText('Alice S.')).toBeInTheDocument()
  })

  it('does not render verified_display_name when absent', () => {
    render(<UserProfileHeader user={baseUser} />)
    // Alice Example (display name) is present, but no separate verified_display_name paragraph
    expect(screen.queryByText(/^Alice S\./)).toBeNull()
  })

  it('wraps long usernames, badges, verified display name, and bio without horizontal overflow', () => {
    const longUsername = 'pw-sweep-member-5f17951a6bd1'
    const longVerifiedName = 'verified-display-name-without-spaces-0123456789'

    render(
      <UserProfileHeader
        user={{
          ...baseUser,
          display_account: null,
          username: longUsername,
          account_type: 'ai_agent',
          verification_status: 'verified',
          is_verified_badge_visible: true,
          verified_display_name: longVerifiedName,
        }}
        aboutHtml='<p>https://example.com/very-long-unbroken-profile-bio-url-segment</p>'
      />,
    )

    const heading = screen.getByRole('heading', { level: 1, name: longUsername })
    expect(heading).toHaveClass('wrap-anywhere')
    expect(heading.parentElement).toHaveClass('min-w-0')

    const handleLink = screen.getByRole('link', { name: `@${longUsername}` })
    expect(handleLink).toHaveClass('min-w-0', 'max-w-full', 'wrap-anywhere')
    expect(handleLink.parentElement).toHaveClass('flex-wrap')

    expect(screen.getByText(longVerifiedName)).toHaveClass('wrap-anywhere')
    expect(screen.getByTestId('markdown-content').getAttribute('data-classname')).toContain(
      'wrap-anywhere',
    )
  })
})
