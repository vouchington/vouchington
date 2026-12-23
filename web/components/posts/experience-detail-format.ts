import type { MoneyRange } from '@ts-shared/money'
import { formatMoney } from '@/lib/money'

export function formatMoneyRange(range: MoneyRange, locale: string): string {
  const minimum = formatMoney(range.minimum, locale)
  return range.maximum ? `${minimum} to ${formatMoney(range.maximum, locale)}` : `${minimum}+`
}
