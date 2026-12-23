import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { ExperienceDetail } from '../experience-detail'
import { formatMoneyRange } from '../experience-detail-format'

describe('experience detail money formatting', () => {
  it('renders a structured bank experience with its localized result and display fields', () => {
    render(
      <ExperienceDetail
        templateKey='bank_account'
        structuredData={{
          attempt: 'apply',
          result: 'approved',
          application_date: '2026-11-08',
          occurred_precision: 'day',
          account_type: 'checking',
          existing_relationship: false,
          direct_deposit_setup: true,
          bonus_requirements: 'Three monthly deposits',
          bonus_amount: { amount: 12_300, currency: 'usd' },
          stated_income_range: {
            minimum: { amount: 4_500_000, currency: 'usd' },
            maximum: { amount: 6_500_000, currency: 'usd' },
          },
        }}
      />,
    )

    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.getByText('November 8, 2026')).toBeInTheDocument()
    expect(screen.getByText('Checking')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
    expect(screen.getByText('Yes')).toBeInTheDocument()
    expect(screen.getByText('Three monthly deposits')).toBeInTheDocument()
    expect(screen.getByText('$123.00')).toBeInTheDocument()
    expect(screen.getByText('$45,000.00 to $65,000.00')).toBeInTheDocument()
  })

  it('renders a free-form outcome and month precision without a template', () => {
    render(
      <ExperienceDetail
        templateKey={null}
        structuredData={{
          outcome_text: 'Found a new trail',
          application_date: '2026-11-01',
          occurred_precision: 'month',
        }}
      />,
    )

    expect(screen.getByText('Found a new trail')).toBeInTheDocument()
    expect(screen.getByText('November 2026')).toBeInTheDocument()
    expect(screen.queryByText('Attempt')).not.toBeInTheDocument()
  })

  it('formats a single monetary value with the active UI locale', () => {
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <ExperienceDetail
          templateKey='credit_card'
          structuredData={{
            attempt: 'apply',
            result: 'approved',
            credit_limit: { amount: 3500, currency: 'usd' },
          }}
        />
      </UiLocaleProvider>,
    )

    expect(screen.getByText(/35,00.*US\$/)).toBeInTheDocument()
    expect(screen.queryByText('$35.00')).not.toBeInTheDocument()
  })

  it('formats bounded and open-ended monetary ranges', () => {
    expect(
      formatMoneyRange(
        {
          minimum: { amount: 3500, currency: 'usd' },
          maximum: { amount: 5000, currency: 'usd' },
        },
        'es',
        createTranslator('es', esMessages),
      ),
    ).toBe('35,00 US$ a 50,00 US$')
    expect(
      formatMoneyRange(
        {
          minimum: { amount: 3500, currency: 'usd' },
          maximum: null,
        },
        'es',
        createTranslator('es', esMessages),
      ),
    ).toBe('35,00 US$+')
  })
})
