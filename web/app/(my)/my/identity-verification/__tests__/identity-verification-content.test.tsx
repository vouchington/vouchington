import { mockOnError } from '@/test-helpers/app/identity-verification/identity-verification-content.mock-support'

import { describe, it, expect, vi, beforeEach } from 'vitest'

import { render, screen, fireEvent, waitFor } from '@testing-library/react'

import { IdentityVerificationContent } from '../identity-verification-content'

import { ApiError } from '@vouchington/api-client'

import { startMyIdentityVerificationCheckout } from '@/lib/api/client/identity-verification'

const mockStart = vi.mocked(startMyIdentityVerificationCheckout)

const defaultProps = {
  verifiedBadgeVisible: true,
  publicVerifiedNameDisplay: 'hidden' as const,
  verificationFee: '$5.00',
}

describe('IdentityVerificationContent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockOnError.mockReturnValue('Failed to update display preferences.')
    // Mock window.location.href assignment
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { href: '' },
    })
  })

  describe('unverified status', () => {
    it('renders the Get ID Verified heading', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='unverified'
        />,
      )
      expect(screen.getByRole('heading', { name: /get id verified/i })).toBeInTheDocument()
    })

    it('renders the start verification button', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='unverified'
        />,
      )
      expect(screen.getByRole('button', { name: /verify my identity/i })).toBeInTheDocument()
    })

    it('shows verification fee in the description', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='unverified'
          verificationFee='$9.99'
        />,
      )
      expect(screen.getByText(/\$9\.99/)).toBeInTheDocument()
    })

    it('redirects to checkout URL on start button click', async () => {
      mockStart.mockResolvedValue({ url: 'https://checkout.stripe.com/pay/cs_test' })
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='unverified'
        />,
      )
      fireEvent.click(screen.getByRole('button', { name: /verify my identity/i }))
      await waitFor(() => {
        expect(window.location.href).toBe('https://checkout.stripe.com/pay/cs_test')
      })
    })

    it('shows ApiError message on checkout failure', async () => {
      mockStart.mockRejectedValue(
        new ApiError('Not eligible', 422, { code: 'UNPROCESSABLE', message: 'Not eligible' }),
      )
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='unverified'
        />,
      )
      fireEvent.click(screen.getByRole('button', { name: /verify my identity/i }))
      await waitFor(() => {
        expect(screen.getByText('Not eligible')).toBeInTheDocument()
      })
    })

    it.each([new Error('network'), new ApiError('database unavailable', 503)])(
      'shows fallback error message on %s',
      async error => {
        mockStart.mockRejectedValue(error)
        render(
          <IdentityVerificationContent
            {...defaultProps}
            verificationStatus='unverified'
          />,
        )
        fireEvent.click(screen.getByRole('button', { name: /verify my identity/i }))
        await waitFor(() => {
          expect(screen.getByText('Failed to start verification.')).toBeInTheDocument()
        })
      },
    )
  })

  describe('payment_pending status', () => {
    it('renders the Payment In Progress heading', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='payment_pending'
        />,
      )
      expect(screen.getByRole('heading', { name: /payment in progress/i })).toBeInTheDocument()
    })

    it('renders no action button', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='payment_pending'
        />,
      )
      expect(screen.queryByRole('button')).toBeNull()
    })
  })

  describe('identity_pending status', () => {
    it('renders the Verification In Progress heading', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='identity_pending'
        />,
      )
      expect(screen.getByRole('heading', { name: /verification in progress/i })).toBeInTheDocument()
    })

    it('renders a Continue Verification button', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='identity_pending'
        />,
      )
      expect(screen.getByRole('button', { name: /continue verification/i })).toBeInTheDocument()
    })
  })
})
