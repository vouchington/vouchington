import { LinkTab, LinkTabs } from '@/components/shared/link-tabs'
import type { getListMediaTabs } from './list-tabs'

export function ListMediaNav({
  id,
  tabs,
  activeTab,
  unread,
  inline,
  label,
}: {
  id: string
  tabs: ReturnType<typeof getListMediaTabs>
  activeTab: string
  unread: boolean
  inline: boolean
  label: string
}) {
  return (
    <LinkTabs
      label={label}
      data-pw='list-tabs'
    >
      {tabs.map(tab => {
        const query = new URLSearchParams()
        if (tab.key !== 'all') query.set('tab', tab.key)
        if (unread) query.set('unread', '1')
        if (inline) query.set('reading', 'inline')
        const href = query.size ? `/list/${id}?${query}` : `/list/${id}`
        const isActive = activeTab === tab.key
        return (
          <LinkTab
            key={tab.key}
            href={href}
            active={isActive}
            // oxlint-disable-next-line no-mistakes/playwright-literals -- static template over finite tab key enum
            data-pw={`list-tab-${tab.key}`}
          >
            {tab.label}
          </LinkTab>
        )
      })}
    </LinkTabs>
  )
}
