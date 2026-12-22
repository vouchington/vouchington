import { formatPublicCount } from '@/lib/utils/format-public-count'
import { formatCompactNumber, type NumberFormatLocale } from '@ts-shared/utils/format'

/** Append a plus to positive minimum counts and compact capped counts (such as "1K+"). */
export function formatCappedCount(
  count: number,
  capped: boolean,
  locale?: NumberFormatLocale,
  minimum = false,
): string {
  return capped
    ? `${formatCompactNumber(count, locale)}+`
    : formatPublicCount(count, minimum, locale)
}
