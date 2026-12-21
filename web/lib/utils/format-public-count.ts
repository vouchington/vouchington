import { formatNumber, type NumberFormatLocale } from '@ts-shared/utils/format'

export function formatPublicCount(count: number, minimum: boolean, locale?: NumberFormatLocale) {
  const formatted = formatNumber(count, locale)
  return minimum && count > 0 ? `${formatted}+` : formatted
}
