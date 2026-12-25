'use client'

import Link from 'next/link'
import { createCommunityPathname } from '@/lib/links/entity-href'
import { requestPostsQueueTab } from './mod-queue-tab-request'

/** The toast's link to the posts waiting for approval. It takes the toast's button styling. */
export function OpenQueueLink({
  communitySlug,
  label,
  onOpen,
}: {
  communitySlug: string
  label: string
  /** Runs when this tab follows the link, not when the link opens in another one. */
  onOpen: () => void
}) {
  return (
    <Link
      href={createCommunityPathname(communitySlug, '/settings/moderation?tab=posts')}
      onNavigate={() => {
        requestPostsQueueTab(communitySlug)
        onOpen()
      }}
      data-button
      data-action
    >
      {label}
    </Link>
  )
}
