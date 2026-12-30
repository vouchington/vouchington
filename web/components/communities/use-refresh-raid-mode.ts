'use client'

import { useEffect, useRef, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { getRestrictionCommunitySlug } from '@/lib/api/client/community-restrictions'
import { createCommunityPathname } from '@/lib/links/entity-href'
import type { Community } from '@/types/api-responses'

export function useRefreshRaidMode(community: Pick<Community, 'id' | 'slug'>) {
  const router = useRouter()
  const [isNavigating, startNavigation] = useTransition()
  const current = useRef<string | null>(null)
  useEffect(() => {
    current.current = community.id
    return () => {
      current.current = null
    }
  }, [community.id])

  function refreshRaidMode() {
    startNavigation(async () => {
      // Resolve once even for Lift all. If the lookup fails, let the page check access
      // and existence by ID. The old slug could now point at a different community.
      const slug = await getRestrictionCommunitySlug(community.id).catch(() => null)
      if (current.current !== community.id) return
      if (slug === community.slug) {
        router.refresh()
        return
      }
      const path = createCommunityPathname(slug ?? community.id, '/settings/moderation')
      router.replace(path + window.location.search + window.location.hash, { scroll: false })
    })
  }
  return { isNavigating, refreshRaidMode }
}
