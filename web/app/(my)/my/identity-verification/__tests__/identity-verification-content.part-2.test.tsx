import {
  mockOnError,
  mockOnSuccess,
} from '@/test-helpers/app/identity-verification/identity-verification-content.mock-support'

import { describe, it, expect, vi, beforeEach } from 'vitest'

import { render, screen, fireEvent, waitFor } from '@testing-library/react'

import { IdentityVerificationContent } from '../identity-verification-content'

import { ApiError } from '@vouchington/api-client'

import { updateMyIdentityVerificationDisplayPreferences } from '@/lib/api/client/identity-verification'

const mockUpdatePrefs = vi.mocked(updateMyIdentityVerificationDisplayPreferences)

const defaultProps = {
  verifiedBadgeVisible: true,
  publicVerifiedNameDisplay: 'hidden' as const,
  verificationFee: '$5.00',
}

describe('IdentityVerificationContent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockOnError.mockReturnValue('Failed to update display preferences.')
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { href: '' },
    })
  })

  describe('verified status', () => {
    it('renders the Verified heading', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='verified'
        />,
      )
      expect(screen.getByRole('heading', { name: /^verified$/i })).toBeInTheDocument()
    })

    it('renders the save preferences button', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='verified'
        />,
      )
      expect(screen.getByRole('button', { name: /save preferences/i })).toBeInTheDocument()
    })

    it('calls updateMyIdentityVerificationDisplayPreferences on save', async () => {
      mockUpdatePrefs.mockResolvedValue({
        verification_status: 'verified',
        verification_provider: null,
        verification_completed_at: null,
        is_verified_badge_visible: false,
        public_verified_name_display: 'hidden',
      })
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='verified'
        />,
      )
      fireEvent.click(screen.getByRole('switch'))
      fireEvent.click(screen.getByRole('button', { name: /save preferences/i }))
      await waitFor(() => {
        expect(mockUpdatePrefs).toHaveBeenCalledWith({
          is_verified_badge_visible: false,
        })
      })
    })

    it('shows success message after saving', async () => {
      mockUpdatePrefs.mockResolvedValue({
        verification_status: 'verified',
        verification_provider: null,
        verification_completed_at: null,
        is_verified_badge_visible: false,
        public_verified_name_display: 'hidden',
      })
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='verified'
        />,
      )
      expect(screen.queryByText('Display preferences saved.')).toBeNull()
      fireEvent.click(screen.getByRole('switch'))
      fireEvent.click(screen.getByRole('button', { name: /save preferences/i }))
      expect(await screen.findByText('Display preferences saved.')).toBeInTheDocument()
      // The toast announces it, so the inline copy is no live region.
      expect(screen.queryByRole('status')).toBeNull()
      expect(mockOnSuccess).toHaveBeenCalledWith('Display preferences saved.')
    })

    it('can restore Hidden after a lost reply without changing the badge', async () => {
      mockOnError.mockReturnValue('Timeout')
      mockUpdatePrefs.mockRejectedValueOnce(new ApiError('Timeout', 504)).mockResolvedValueOnce({
        verification_status: 'verified',
        verification_provider: null,
        verification_completed_at: null,
        is_verified_badge_visible: true,
        public_verified_name_display: 'hidden',
      })
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='verified'
        />,
      )
      const select = screen.getByRole('combobox')
      const save = screen.getByRole('button', { name: /save preferences/i })
      fireEvent.change(select, { target: { value: 'full_name' } })
      fireEvent.click(save)
      await screen.findByText('Timeout')
      fireEvent.change(select, { target: { value: 'hidden' } })
      expect(save).toBeEnabled()
      fireEvent.click(save)
      await screen.findByText('Display preferences saved.')
      expect(mockUpdatePrefs).toHaveBeenLastCalledWith({ public_verified_name_display: 'hidden' })
      expect(save).toBeDisabled()
    })

    it('shows ApiError message on save failure', async () => {
      mockOnError.mockReturnValue('Forbidden')
      mockUpdatePrefs.mockRejectedValue(
        new ApiError('Forbidden', 403, { code: 'FORBIDDEN', message: 'Forbidden' }),
      )
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='verified'
        />,
      )
      fireEvent.click(screen.getByRole('switch'))
      fireEvent.click(screen.getByRole('button', { name: /save preferences/i }))
      expect(await screen.findByText('Forbidden')).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(mockOnError).toHaveBeenCalledWith(expect.any(ApiError), {
        fallback: 'Failed to update display preferences.',
        tags: { form: 'identity-verification-display-preferences' },
      })
    })
  })

  describe('failed status', () => {
    it('renders the Verification Failed heading', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='failed'
        />,
      )
      expect(screen.getByRole('heading', { name: /verification failed/i })).toBeInTheDocument()
    })

    it('renders the Try Again button', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='failed'
        />,
      )
      expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
    })
  })

  describe('duplicate_id status', () => {
    it('renders the ID Already in Use heading', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='duplicate_id'
        />,
      )
      expect(screen.getByRole('heading', { name: /id already in use/i })).toBeInTheDocument()
    })

    it('renders a Contact Support link', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='duplicate_id'
        />,
      )
      const link = screen.getByRole('link', { name: /contact support/i })
      expect(link.getAttribute('href')).toBe('mailto:support@voucha.ai')
    })

    it('renders no action button (contact support is a link)', () => {
      render(
        <IdentityVerificationContent
          {...defaultProps}
          verificationStatus='duplicate_id'
        />,
      )
      expect(screen.queryByRole('button')).toBeNull()
    })
  })
})
