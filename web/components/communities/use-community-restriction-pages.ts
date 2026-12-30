'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getCommunityRestrictionPage } from '@/lib/api/client/community-restrictions'
import onError from '@/lib/on-error'
import type { CommunityRestrictionsResponseBody } from '@/types/api-responses'

export function useCommunityRestrictionPages(
  communityId: string,
  initialData: CommunityRestrictionsResponseBody,
) {
  const t = useTranslations()
  const [page, setPage] = useState<{
    communityId: string
    initialData: CommunityRestrictionsResponseBody
    status: 'active' | 'past'
    data: CommunityRestrictionsResponseBody
  } | null>(null)
  const [loadingPage, setLoadingPage] = useState<{
    communityId: string
    initialData: CommunityRestrictionsResponseBody
    replacesList: boolean
  } | null>(null)
  const generationRef = useRef(0)
  const loadingRef = useRef(false)
  useEffect(() => {
    generationRef.current += 1
    loadingRef.current = false
    return () => {
      generationRef.current += 1
    }
  }, [communityId, initialData])
  const currentPage =
    page?.communityId === communityId && page.initialData === initialData ? page : null
  const isLoading =
    loadingPage?.communityId === communityId && loadingPage.initialData === initialData
  const visibleData = currentPage?.data ?? initialData
  const restrictions = visibleData.results.flatMap(ref => {
    const restriction = visibleData.community_restrictions[ref.id]
    return restriction ? [restriction] : []
  })
  async function load(status: 'active' | 'past', after?: string) {
    if (loadingRef.current) return
    const generation = generationRef.current
    loadingRef.current = true
    setLoadingPage({ communityId, initialData, replacesList: !after })
    try {
      const data = await getCommunityRestrictionPage(communityId, { status, after })
      if (generation !== generationRef.current) return
      setPage(previous => {
        if (generation !== generationRef.current) return previous
        const previousData =
          previous?.communityId === communityId && previous.initialData === initialData
            ? previous.data
            : initialData
        return {
          communityId,
          initialData,
          status,
          data: after
            ? {
                ...data,
                results: [...previousData.results, ...data.results],
                community_restrictions: {
                  ...previousData.community_restrictions,
                  ...data.community_restrictions,
                },
              }
            : data,
        }
      })
    } catch (err) {
      if (generation !== generationRef.current) return
      onError(err, {
        fallback: t(
          'extracted.communities.communityAgentPromptHistory.failedToLoadHistory_eeddd17d',
        ),
        tags: { form: 'community-restrictions' },
      })
    } finally {
      if (generation === generationRef.current) {
        loadingRef.current = false
        setLoadingPage(null)
      }
    }
  }
  return {
    status: currentPage?.status ?? 'active',
    visibleData,
    restrictions,
    isLoading,
    // False while "Load more" adds to the list: the rows already shown stay valid.
    isReplacingList: isLoading && loadingPage.replacesList,
    load,
    resetRestrictions: () => {
      generationRef.current += 1
      loadingRef.current = false
      setLoadingPage(null)
      setPage(null)
    },
  }
}
