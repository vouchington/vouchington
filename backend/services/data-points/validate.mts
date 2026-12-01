import * as AjvModule from 'ajv'
import * as addFormatsModule from 'ajv-formats'
import assert from 'http-assert'
import {
  CREDIT_CARD_SCHEMA,
  BANK_ACCOUNT_SCHEMA,
  DEFAULT_DATA_POINT_TOPIC_IDS_MAX_ITEMS,
  createCreditCardSchema,
  createBankAccountSchema,
} from '@ts-shared/data-points'
import { createCodedError } from '@vouchington/sentry'
import {
  STRUCTURED_DATA_FIELD_REQUIRED,
  STRUCTURED_DATA_INVALID,
} from '@modules/on-error/error-codes'
import type { StructuredDataPoint } from './types.mts'
import { isValidVertical } from './verticals.mts'
import { isMoney, isMoneyRange, type CurrencyCode } from '@ts-shared/money'

type AjvConstructor = typeof AjvModule.Ajv
type AddFormats = (ajv: InstanceType<AjvConstructor>) => InstanceType<AjvConstructor>

const AjvCtor = (AjvModule.default ?? AjvModule) as unknown as AjvConstructor
const addFormats = (addFormatsModule.default ?? addFormatsModule) as unknown as AddFormats

// Compile schemas once at module load — validation is synchronous after this.
const ajv = new AjvCtor({ allErrors: false })
addFormats(ajv)

const validateCreditCard = ajv.compile(CREDIT_CARD_SCHEMA)
const validateBankAccount = ajv.compile(BANK_ACCOUNT_SCHEMA)
const validatorsByTopicIdsMaxItems = new Map<
  number,
  {
    validateBankAccount: typeof validateBankAccount
    validateCreditCard: typeof validateCreditCard
  }
>()

export type StructuredDataValidationOptions = {
  topicIdsMaxItems?: number
}

type StructuredDataFieldError = Error & { code: string; field?: string; status: number }

/**
 * Turns the first schema failure into a coded 422 that names the field (`result`,
 * `stated_income_range.minimum`), so clients show their own copy instead of the validator text.
 */
function structuredDataSchemaError(errors: typeof ajv.errors): StructuredDataFieldError {
  const err = errors?.[0]
  if (!err) return createCodedError(422, 'structured_data is invalid', STRUCTURED_DATA_INVALID)
  const path = err.instancePath.split('/').filter(Boolean)
  const params = err.params as { missingProperty?: string; additionalProperty?: string }
  const extra = params.missingProperty ?? params.additionalProperty
  if (extra) path.push(extra)
  const field = path.join('.')
  const parent = err.instancePath.split('/').filter(Boolean).join('.')
  const message = `${parent ? `structured_data.${parent}` : 'structured_data'} ${err.message ?? 'is invalid'}`
  const error = createCodedError(
    422,
    message,
    err.keyword === 'required' ? STRUCTURED_DATA_FIELD_REQUIRED : STRUCTURED_DATA_INVALID,
  ) as StructuredDataFieldError
  if (field) error.field = field
  return error
}

export function assertValidStructuredData(
  vertical: string,
  data: unknown,
  options: StructuredDataValidationOptions = {},
): StructuredDataPoint {
  assert(isValidVertical(vertical), 422, 'Invalid data_point_vertical')
  assert(
    data !== null && typeof data === 'object' && !Array.isArray(data),
    422,
    'structured_data must be an object',
  )

  const validators = getValidators(options.topicIdsMaxItems)
  const validate =
    vertical === 'credit_card' ? validators.validateCreditCard : validators.validateBankAccount
  const valid = validate(data)
  if (!valid) throw structuredDataSchemaError(validate.errors)
  assertOneStructuredDataCurrency(data as StructuredDataPoint)

  return data as StructuredDataPoint
}

function assertOneStructuredDataCurrency(data: StructuredDataPoint): void {
  const currencies: CurrencyCode[] = [data.currency]
  if (data.stated_income_range != null) {
    assert(
      isMoneyRange(data.stated_income_range),
      422,
      'stated_income_range must be a valid money range',
    )
    currencies.push(data.stated_income_range.minimum.currency)
    if (data.stated_income_range.maximum) {
      currencies.push(data.stated_income_range.maximum.currency)
    }
  }
  const monetaryValues =
    data.vertical === 'credit_card'
      ? [data.credit_limit, data.total_credit_limit_all_cards]
      : [data.bonus_amount, data.minimum_balance_requirement]
  for (const money of monetaryValues) {
    if (isMoney(money)) currencies.push(money.currency)
  }
  assert(
    currencies.every(currency => currency === data.currency),
    422,
    'all structured_data money must use structured_data.currency',
  )
}

function getValidators(topicIdsMaxItems = DEFAULT_DATA_POINT_TOPIC_IDS_MAX_ITEMS) {
  if (topicIdsMaxItems === DEFAULT_DATA_POINT_TOPIC_IDS_MAX_ITEMS) {
    return { validateBankAccount, validateCreditCard }
  }
  const existing = validatorsByTopicIdsMaxItems.get(topicIdsMaxItems)
  if (existing) return existing
  const validators = {
    validateBankAccount: ajv.compile(createBankAccountSchema({ topicIdsMaxItems })),
    validateCreditCard: ajv.compile(createCreditCardSchema({ topicIdsMaxItems })),
  }
  validatorsByTopicIdsMaxItems.set(topicIdsMaxItems, validators)
  return validators
}
