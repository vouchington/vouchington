import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import {
  createReferralLinkValidationRule,
  updateReferralLinkValidation,
  updateReferralLinkValidationRule,
} from '@/lib/api/client/referral-link-validations'
import { ValidationForm } from '../validation-form'
import { ValidationRuleForm } from '../validation-rule-form'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/referral-link-validations'), () => ({
  createAndLinkValidationToReferralProgram: vi.fn<VitestLooseMock>(),
  createReferralLinkValidation: vi.fn<VitestLooseMock>(),
  createReferralLinkValidationRule: vi.fn<VitestLooseMock>(),
  updateReferralLinkValidation: vi.fn<VitestLooseMock>(),
  updateReferralLinkValidationRule: vi.fn<VitestLooseMock>(),
}))

const saved = {
  id: 'val-1',
  slug: 'cards',
  user_help_text: 'Old help',
  updated_at: '2026-01-01T00:00:00.000Z',
}

describe('referral validation forms with unsaved text', () => {
  it('asks until the help text matches the saved validation', async () => {
    vi.mocked(updateReferralLinkValidation).mockResolvedValue({
      validation: { ...saved, user_help_text: 'New help' },
    } as never)
    renderWithSiteLink(
      <ValidationForm
        programSlug='cards-program'
        existing={saved}
      />,
    )
    typeInto(/Help/, 'New help')
    expect(asksThenStays()).toBe(true)
    typeInto(/Help/, 'Old help')
    expect(asksThenStays()).toBe(false)
    typeInto(/Help/, 'New help')
    await act(async () => {
      fireEvent.submit(document.querySelector('form')!)
    })
    expect(asksThenStays()).toBe(false)
  })

  it('keeps the warning on failure and clears it for the record returned on retry', async () => {
    vi.mocked(updateReferralLinkValidation)
      .mockRejectedValueOnce(new Error('Failed'))
      .mockResolvedValueOnce({
        validation: { ...saved, slug: 'renamed', user_help_text: 'Latest' },
      })
    renderWithSiteLink(
      <ValidationForm
        programSlug='cards-program'
        existing={saved}
      />,
    )
    typeInto('Slug', 'renamed')
    const form = screen.getByLabelText('Slug').closest('form')!
    await act(async () => {
      fireEvent.submit(form)
    })
    expect(asksThenStays()).toBe(true)
    await act(async () => {
      fireEvent.submit(form)
    })
    expect(screen.getByLabelText(/Help/)).toHaveValue('Latest')
    expect(asksThenStays()).toBe(false)
  })

  it('keeps failed rule edits dirty and accepts the stored hostname on retry', async () => {
    const rule = {
      id: 'r1',
      referral_program_link_validation_id: saved.id,
      hostname: 'refer.example.com',
      pathname: '/old',
      is_referral_link_url: true,
      is_invalid_referral_link_url: false,
      user_error_text: null,
      example_urls: null,
    }
    vi.mocked(updateReferralLinkValidationRule)
      .mockRejectedValueOnce(new Error('Failed'))
      .mockResolvedValueOnce({
        validation_rule: { ...rule, hostname: 'new.example.com', pathname: '/new' },
      })
    renderWithSiteLink(
      <ValidationRuleForm
        validationId={saved.id}
        existing={rule}
      />,
    )
    typeInto('Pathname (SQL LIKE)', '/new')
    const form = screen.getByLabelText('Hostname').closest('form')!
    await act(async () => {
      fireEvent.submit(form)
    })
    expect(asksThenStays()).toBe(true)
    await act(async () => {
      fireEvent.submit(form)
    })
    expect(screen.getByLabelText('Hostname')).toHaveValue('new.example.com')
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a new rule until it is added', async () => {
    vi.mocked(createReferralLinkValidationRule).mockResolvedValue({} as never)
    renderWithSiteLink(<ValidationRuleForm validationId='val-1' />)
    typeInto('User Error Text', 'Not a referral link')
    expect(asksThenStays()).toBe(true)
    typeInto('User Error Text', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Hostname', 'refer.example.com')
    typeInto('Pathname (SQL LIKE)', '/refer/%')
    typeInto('User Error Text', 'Not a referral link')
    fireEvent.submit(screen.getByRole('button', { name: /add rule/i }).closest('form')!)
    await waitFor(() => expect(createReferralLinkValidationRule).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })
})
