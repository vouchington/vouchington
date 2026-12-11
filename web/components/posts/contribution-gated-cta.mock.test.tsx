import type { ReactNode } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ContributionGatedCta } from './contribution-gated-cta'

const { mockOpenEmailVerificationRecovery, mockRefresh } = vi.hoisted(() => ({
  mockOpenEmailVerificationRecovery: vi.fn<VitestLooseMock>(),
  mockRefresh: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/email-verification-recovery-context'), () => ({
  useEmailVerificationRecovery: () => ({
    openEmailVerificationRecovery: mockOpenEmailVerificationRecovery,
  }),
}))

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        ...props
      }: {
        children: ReactNode
        href: string
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

describe('ContributionGatedCta', () => {
  describe('account_too_new', () => {
    it('renders upgrade CTA with View plans button linking to /plans when canUpgrade is true', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'account_too_new' }}
          canUpgrade
          actionNoun='start a discussion'
        />,
      )
      expect(screen.getByText('Almost there. Just a short wait')).toBeInTheDocument()
      const primaryBtn = screen.getByRole('link', { name: 'View plans' })
      expect(primaryBtn).toBeInTheDocument()
      expect(primaryBtn.getAttribute('href')).toBe('/plans')
      expect(primaryBtn.getAttribute('data-pw')).toBe('contribution-gated-cta-primary')
    })

    it('hides View plans when canUpgrade is false', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'account_too_new' }}
          canUpgrade={false}
          actionNoun='start a discussion'
        />,
      )
      expect(screen.getByText('Almost there. Just a short wait')).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull()
    })

    it('shows how long a new account has to wait', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'account_too_new' }}
          canUpgrade
          waitSeconds={3 * 86_400}
        />,
      )
      expect(screen.getByText(/You can try again in 3 days\./)).toBeInTheDocument()
    })

    it('carries data-pw on the root card and omits secondary link', () => {
      const { container } = render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'account_too_new' }}
          canUpgrade
        />,
      )
      expect(container.querySelector('[data-pw="contribution-gated-cta"]')).not.toBeNull()
      expect(container.querySelector('[data-pw="contribution-gated-cta-secondary"]')).toBeNull()
      expect(screen.queryByText(/skip verification/i)).toBeNull()
    })

    it('mentions the actionNoun in the description', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'account_too_new' }}
          canUpgrade
          actionNoun='write a review'
        />,
      )
      expect(screen.getByText(/write a review/)).toBeInTheDocument()
    })
  })

  describe('email_verification_required', () => {
    it('renders a verify email recovery button that opens recovery and refreshes on verification', () => {
      mockOpenEmailVerificationRecovery.mockClear()
      mockRefresh.mockClear()
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'email_verification_required' }}
          canUpgrade
          actionNoun='write a review'
        />,
      )
      expect(screen.getByText(/Verify your email to write a review/)).toBeInTheDocument()
      const primaryBtn = screen.getByRole('button', { name: 'Verify email' })
      expect(primaryBtn).toBeEnabled()
      fireEvent.click(primaryBtn)
      expect(mockOpenEmailVerificationRecovery).toHaveBeenCalledTimes(1)
      const [{ onVerified }] = mockOpenEmailVerificationRecovery.mock.calls[0] as [
        { onVerified: () => void },
      ]
      onVerified()
      expect(mockRefresh).toHaveBeenCalledTimes(1)
    })

    it('renders secondary plans link when canUpgrade is true', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'email_verification_required' }}
          canUpgrade
        />,
      )
      const secondary = screen.getByText(/Or upgrade to skip verification/i)
      expect(secondary).toBeInTheDocument()
      const link = secondary.closest('a') ?? secondary
      expect((link as HTMLAnchorElement).getAttribute('href')).toBe('/plans')
      expect(secondary.closest('[data-pw="contribution-gated-cta-secondary"]')).not.toBeNull()
    })

    it('omits secondary plans link when canUpgrade is false', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'email_verification_required' }}
          canUpgrade={false}
        />,
      )
      expect(screen.getByRole('button', { name: 'Verify email' })).toBeEnabled()
      expect(screen.queryByText(/skip verification/i)).toBeNull()
    })

    it('carries data-pw on the root card', () => {
      const { container } = render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'email_verification_required' }}
          canUpgrade
        />,
      )
      expect(container.querySelector('[data-pw="contribution-gated-cta"]')).not.toBeNull()
    })
  })

  describe('unknown / no reason', () => {
    it('renders generic fallback CTA linking to /plans when canUpgrade is true', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false }}
          canUpgrade
        />,
      )
      expect(screen.getByText(/You can't post right now/)).toBeInTheDocument()
      const primaryBtn = screen.getByRole('link', { name: 'View plans' })
      expect(primaryBtn.getAttribute('href')).toBe('/plans')
    })

    it('hides View plans in generic fallback when canUpgrade is false', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false }}
          canUpgrade={false}
        />,
      )
      expect(screen.getByText(/You can't post right now/)).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull()
    })

    it('uses actionNoun in the fallback title', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false }}
          canUpgrade={false}
          actionNoun='share an experience'
        />,
      )
      expect(screen.getByText(/You can't share an experience right now/)).toBeInTheDocument()
    })

    it('does not render a secondary link', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false }}
          canUpgrade
        />,
      )
      expect(screen.queryByText(/skip verification/i)).toBeNull()
    })
  })

  describe('admission limit', () => {
    it('names the limit and the wait, and shows View plans when canUpgrade is true', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: true }}
          admission={{ allowed: false, reason: 'type_limit', retry_after_seconds: 1563 }}
          canUpgrade
          waitSeconds={1563}
          actionNoun='write a review'
        />,
      )

      expect(screen.getByText(/You can't write a review right now/)).toBeInTheDocument()
      expect(
        screen.getByText('You have reached the posting limit. You can try again in 27 minutes.'),
      ).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'View plans' })).toBeInTheDocument()
    })

    it('does not render View plans when canUpgrade is false', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: true }}
          admission={{ allowed: false, reason: 'type_limit', retry_after_seconds: 60 }}
          canUpgrade={false}
          waitSeconds={60}
        />,
      )

      expect(screen.getByText(/You can try again in 1 minute\./)).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull()
    })

    it('falls back to a plain retry line when the server sent no wait', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: true }}
          admission={{ allowed: false, reason: 'type_limit' }}
          canUpgrade={false}
        />,
      )

      expect(screen.getByText(/Please try again later\./)).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull()
    })

    it('keeps account-age guidance when both account and action gates block', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'account_too_new' }}
          admission={{
            allowed: false,
            reason: 'type_limit',
            retry_after_seconds: 60,
          }}
          canUpgrade
          actionNoun='write a review'
        />,
      )

      expect(screen.getByText('Almost there. Just a short wait')).toBeInTheDocument()
      expect(screen.queryByText(/posting limit/)).toBeNull()
    })
  })

  describe('default actionNoun', () => {
    it('defaults to "post" when no actionNoun provided', () => {
      render(
        <ContributionGatedCta
          status={{ allowed: false, reason: 'account_too_new' }}
          canUpgrade
        />,
      )
      expect(screen.getByText(/before they can post\./)).toBeInTheDocument()
    })
  })
})
