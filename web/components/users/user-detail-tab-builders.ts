// Tab visibility rule: hide when count is 0 unless the user is currently on
// that tab's URL. See web/AGENTS.md "Entity-detail tab visibility".

import type { MessageKey } from '@ts-shared/ui-messages'
import type { useTranslations } from '@/lib/i18n/use-translations'
import type { UserMetrics } from '@/types/user-metrics'
import type { UserDetailTab } from './user-detail-tab-types'
import type { NumberFormatLocale } from '@ts-shared/utils/format'
import { formatCappedCount } from '@/lib/users/format-capped-count'

type PublicContentKey = 'reviews' | 'discussions' | 'comments'

export function buildContentTab(
  userPath: string,
  metrics: UserMetrics | undefined,
  key: PublicContentKey,
  t: ReturnType<typeof useTranslations>,
  labelKey: MessageKey,
  activeRouteSuffix: string,
  uiLocale?: NumberFormatLocale,
): UserDetailTab[] {
  const count = metrics?.count[key] ?? 0

  const routeSuffix = `/${key}`
  if (count === 0 && activeRouteSuffix !== routeSuffix) return []

  const countDisplay = formatCappedCount(
    count,
    metrics?.count_capped[key] ?? false,
    uiLocale,
    metrics?.counts_are_minimum,
  )
  return [
    {
      value: key,
      label: t(labelKey, { count: countDisplay }),
      href: `${userPath}${routeSuffix}`,
      routeSuffix,
    },
  ]
}

export function buildCountTab(
  count: number,
  capped: boolean,
  value: string,
  t: ReturnType<typeof useTranslations>,
  labelKey: MessageKey,
  userPath: string,
  routeSuffix: string,
  activeRouteSuffix: string,
  uiLocale?: NumberFormatLocale,
): UserDetailTab[] {
  if (count === 0 && activeRouteSuffix !== routeSuffix) return []

  return [
    {
      value,
      label: t(labelKey, { count: formatCappedCount(count, capped, uiLocale) }),
      href: `${userPath}${routeSuffix}`,
      routeSuffix,
    },
  ]
}
