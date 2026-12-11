import type { CurrencyCode, Money } from '@ts-shared/money'
import { parsePostgresMoneyAmount } from '@vouchington/utils/money'

export function mapMedianCreditLimits(value: unknown): Money[] {
  const medians = (value ?? []) as { currency_code: CurrencyCode; amount: string }[]
  return medians.map(median => ({
    amount: parsePostgresMoneyAmount(median.amount),
    currency: median.currency_code,
  }))
}
