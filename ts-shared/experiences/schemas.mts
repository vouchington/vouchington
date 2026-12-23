/**
 * Allowed values shared by experience features.
 *
 * Backend search, financial profile validation, MCP input schemas and the money JSON schemas read
 * them.
 *
 * Templates, attempts and outcomes are defined in `templates.mts` and `financial-templates.mts`.
 */

import { CURRENCIES } from '@ts-shared/money'

export type SelectOption = { value: string; label: string }

// ---------------------------------------------------------------------------
// Credit scores
// ---------------------------------------------------------------------------

/** Score ranges on the US FICO 300–850 scale. */
export const CREDIT_SCORE_RANGES: SelectOption[] = [
  { value: '300-579', label: '300–579 (Poor)' },
  { value: '580-669', label: '580–669 (Fair)' },
  { value: '670-739', label: '670–739 (Good)' },
  { value: '740-799', label: '740–799 (Very Good)' },
  { value: '800-850', label: '800–850 (Exceptional)' },
]

/** Sources a credit score may have been pulled from. */
export const CREDIT_SCORE_SOURCES: SelectOption[] = [
  { value: 'credit_karma', label: 'Credit Karma' },
  { value: 'experian', label: 'Experian' },
  { value: 'transunion', label: 'TransUnion' },
  { value: 'equifax', label: 'Equifax' },
  { value: 'fico8', label: 'FICO 8' },
  { value: 'fico9', label: 'FICO 9' },
  { value: 'vantagescore4', label: 'VantageScore 4.0' },
  { value: 'other', label: 'Other' },
]

// ---------------------------------------------------------------------------
// Income
// ---------------------------------------------------------------------------

/** Currencies supported for experience monetary fields. */
export const SUPPORTED_CURRENCIES: SelectOption[] = CURRENCIES.map(currency => ({
  value: currency.code,
  label: currency.code.toUpperCase(),
}))
