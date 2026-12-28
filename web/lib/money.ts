import {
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

const MONTHS_PER_YEAR_NUMBER = 12
const HALF_YEAR_MONTHS_NUMBER = 6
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
  const monthlyAmount = (BigInt(price.amount) + HALF_YEAR_MONTHS) / MONTHS_PER_YEAR
  return formatMoney({ amount: Number(monthlyAmount), currency: price.currency }, locale)
}
