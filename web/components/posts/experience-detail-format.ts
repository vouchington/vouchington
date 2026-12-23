import type { MoneyRange } from '@ts-shared/money'
import type { Translator } from '@ts-shared/ui-messages'
import { formatMoney } from '@/lib/money'

export function formatMoneyRange(range: MoneyRange, locale: string, t: Translator): string {
  const minimum = formatMoney(range.minimum, locale)
  return range.maximum
    ? t('extracted.posts.experienceDetailFormat.range_0db164b4', {
        minimum,
        maximum: formatMoney(range.maximum, locale),
      })
    : `${minimum}+`
}
