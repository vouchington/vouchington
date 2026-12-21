import { formatPublicCount } from '@/lib/utils/format-public-count'
import { formatCompactNumber, type NumberFormatLocale } from '@ts-shared/utils/format'

/** Exact count, or the compact cap with a plus sign (such as "1K+") when the real total is larger. */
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
