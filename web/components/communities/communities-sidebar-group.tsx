/* oxlint-disable no-mistakes/playwright-literals -- Bookmarks items derived from COMMUNITIES_INTENT config; data-pw values are literal strings in the config. */
'use client'

import { useEffect, useRef, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Users, Compass, Plus } from 'lucide-react'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { isActivePath } from '@/lib/utils/path'
import { searchMyCommunities } from '@/lib/api/client/communities'
import { communityHref } from '@/lib/links/entity-href'
import { COMMUNITY_MEMBERSHIP_CHANGED_EVENT } from '@/lib/communities/membership-event'
import type { Community } from '@/types/api-responses'
import { COMMUNITIES_INTENT } from '@/lib/navigation/intents/product-social'
import { useTranslations } from '@/lib/i18n/use-translations'

const bookmarksGroup = COMMUNITIES_INTENT.groups.find(g => g.dataPw === 'sidebar-group-bookmarks')

async function fetchMyCommunities(): Promise<Community[]> {
  const result = await searchMyCommunities(10)
  return result.results.flatMap(r =>
    result.communities[r.id] != null ? [result.communities[r.id] as Community] : [],
  )
}

export function CommunitiesSidebarGroup() {
  const t = useTranslations()
  const pathname = usePathname()
  const [myCommunities, setMyCommunities] = useState<Community[]>([])
  const latestRequest = useRef(0)

  useEffect(() => {
    let cancelled = false
    const request = ++latestRequest.current
    fetchMyCommunities()
      .then(communities => {
        if (!cancelled && request === latestRequest.current) {
          const fetchedIds = new Set(communities.map(c => c.id))
          setMyCommunities(prev => {
            const prepended = prev.filter(c => !fetchedIds.has(c.id))
            return [...prepended, ...communities]
          })
        }
      })
      .catch(Sentry.captureException)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    function handleMembershipChanged() {
      const request = ++latestRequest.current
      fetchMyCommunities()
        .then(communities => {
          if (!cancelled && request === latestRequest.current) setMyCommunities(communities)
        })
        .catch(Sentry.captureException)
    }
    window.addEventListener(COMMUNITY_MEMBERSHIP_CHANGED_EVENT, handleMembershipChanged)
    return () => {
      cancelled = true
      window.removeEventListener(COMMUNITY_MEMBERSHIP_CHANGED_EVENT, handleMembershipChanged)
    }
  }, [])

  useEffect(() => {
    function handleCommunityCreated(e: CustomEvent<Community>) {
      setMyCommunities(prev => [e.detail, ...prev])
    }
    window.addEventListener('communities:created', handleCommunityCreated as EventListener)
    return () => {
      window.removeEventListener('communities:created', handleCommunityCreated as EventListener)
    }
  }, [])

  return (
    <>
      <SidebarGroup data-pw='sidebar-group-communities-explore'>
        <SidebarGroupLabel>
          {t('extracted.communities.communitiesSidebarGroup.explore_3b73900b')}
        </SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname === '/communities'}
              >
                <Link
                  href='/communities'
                  prefetch={false}
                  data-pw='sidebar-explore-communities-link'
                >
                  <Compass />
                  <span>
                    {t('extracted.communities.communitiesSidebarGroup.exploreCommunities_538c18f3')}
                  </span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname === '/communities/create'}
              >
                <Link
                  href='/communities/create'
                  prefetch={false}
                  data-pw='sidebar-create-community-link'
                >
                  <Plus />
                  <span>
                    {t('extracted.communities.communitiesSidebarGroup.createCommunity_62cdc055')}
                  </span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      {bookmarksGroup && (
        <SidebarGroup data-pw={bookmarksGroup.dataPw}>
          <SidebarGroupLabel>{t(bookmarksGroup.label)}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {bookmarksGroup.items.map(item => (
                <SidebarMenuItem key={item.dataPw}>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === item.href}
                  >
                    <Link
                      href={item.href}
                      prefetch={false}
                      data-pw={item.dataPw}
                    >
                      <span>{t(item.label)}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
      {myCommunities.length > 0 && (
        <SidebarGroup data-pw='sidebar-group-my-communities'>
          <SidebarGroupLabel>
            {t('extracted.communities.communitiesSidebarGroup.myCommunities_5bec7a9e')}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {myCommunities.map(community => (
                <SidebarMenuItem key={community.id}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActivePath(pathname, communityHref(community))}
                  >
                    <Link
                      href={communityHref(community)}
                      prefetch={false}
                      title={community.name}
                    >
                      <Users />
                      <span className='truncate'>{community.name}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
    </>
  )
}
