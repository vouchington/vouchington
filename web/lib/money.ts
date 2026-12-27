import {
  MONEY_SCALE,
  getCurrency,
  moneyCatalog,
  parseMajorUnitsToMoney,
  type Money,
  type ScaledMoneyAggregate,
} from '@ts-shared/money'
import { formatNumber } from '@ts-shared/utils/format'
import {
  createMoneyFormat,
  normalizeLocalizedMajorUnitDraft,
} from '@vouchington/utils/money-format'

type MoneyLocale = string | string[]

const DECIMAL_RADIX = 10
const MONTHS_PER_YEAR_NUMBER = 12
const HALF_YEAR_MONTHS_NUMBER = 6
const BIGINT_TEN = BigInt(DECIMAL_RADIX)
const MONTHS_PER_YEAR = BigInt(MONTHS_PER_YEAR_NUMBER)
const HALF_YEAR_MONTHS = BigInt(HALF_YEAR_MONTHS_NUMBER)

export const { formatMoney, majorUnitsInputValue, parseMajorUnitMoneyDraft } =
  createMoneyFormat(moneyCatalog)

export function formatMoneyList(values: ScaledMoneyAggregate[], locale: MoneyLocale): string {
  if (values.length === 0) return formatNumber(0, locale)
  return values.map(value => formatMoney(value, locale)).join(', ')
}

export function compatibleMoneyInputValue(
  value: string,
  currency: Money['currency'],
  locale: string,
): string {
  if (value === '') return value
  try {
    parseMajorUnitsToMoney(normalizeLocalizedMajorUnitDraft(value, locale), currency)
    return value
  } catch {
    return ''
  }
}

export function monthlyEquivalent(price: Money, locale: MoneyLocale): string {
  const exponent = getCurrency(price.currency).minor_unit_exponent
  const scaleFactor = BIGINT_TEN ** BigInt(MONEY_SCALE - exponent)
  const scaledAnnualAmount = BigInt(price.amount) * scaleFactor
  const monthlyAmount = (scaledAnnualAmount + HALF_YEAR_MONTHS) / MONTHS_PER_YEAR
  return formatMoney(
    { amount: monthlyAmount.toString(), currency: price.currency, scale: MONEY_SCALE },
    locale,
  )
}
