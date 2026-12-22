/**
 * JSON Schema (Draft-07) sub-schemas for money values.
 *
 * The backend validates experience submissions with them, through the experience
 * templates, and MCP tools publish them as input schemas.
 */

import { SUPPORTED_CURRENCIES } from './schemas.mts'
import { MAX_MONEY_AMOUNT } from '@ts-shared/money'

const currencyCodeValues = SUPPORTED_CURRENCIES.map(option => option.value)

export const currencyCodeSchema = {
  type: 'string',
  enum: currencyCodeValues,
}

export const moneySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['amount', 'currency'],
  properties: {
    amount: { type: 'integer', minimum: 0, maximum: MAX_MONEY_AMOUNT },
    currency: currencyCodeSchema,
  },
}

export const moneyRangeSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['minimum', 'maximum'],
  properties: {
    minimum: moneySchema,
    maximum: { anyOf: [{ type: 'null' }, moneySchema] },
  },
}
