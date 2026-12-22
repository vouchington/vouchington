import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages, esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CopyrightNoticeStatements } from './copyright-notice-statements'

describe('statement delivery outcomes', () => {
  it.each([
    ['pending', null, 'Delivery pending', 'en-US'],
    ['pending', null, 'Entrega pendiente', 'es'],
    ['claimed', null, 'Delivery pending', 'en-US'],
    ['failed', null, 'Delivery failed', 'en-US'],
    ['bounced', '2026-10-01T12:00:00Z', 'Delivery could not be completed', 'en-US'],
  ] as const)(
    'displays %s accurately while retaining the legal text',
    (state, sentAt, label, locale) => {
      render(
        <CopyrightNoticeStatements
          t={createTranslator(locale, locale === 'es' ? esMessages : enMessages)}
          uiLocale={locale}
          statements={[
            {
              id: 'statement',
              delivery_kind: 'claimant_decision_notice',
              state,
              sent_at: sentAt,
              text: 'Immutable legal statement.',
            },
          ]}
        />,
      )
      expect(screen.getByText(label, { exact: false })).toBeInTheDocument()
      expect(screen.getByText('Immutable legal statement.')).toBeInTheDocument()
      expect(Boolean(screen.queryByText('Delivery pending'))).toBe(
        locale === 'en-US' && (state === 'pending' || state === 'claimed'),
      )
    },
  )

  it('wraps long URLs in statement text so narrow mobile viewports do not overflow', () => {
    const statementText =
      'You may submit a counter-notice at https://voucha.ai/copyright/notices/019f0000-0000-7000-8000-000000000001/counter-notice.'
    render(
      <CopyrightNoticeStatements
        t={createTranslator('en-US', enMessages)}
        uiLocale='en-US'
        statements={[
          {
            id: 'statement-long-url',
            delivery_kind: 'poster_review_notice',
            state: 'sent',
            sent_at: '2026-10-01T12:00:00Z',
            text: statementText,
          },
        ]}
      />,
    )

    expect(screen.getByText(statementText)).toHaveClass(
      'whitespace-pre-wrap',
      '[overflow-wrap:anywhere]',
    )
  })
})
