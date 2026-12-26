'use client'

import { useLandingPageDetails } from './use-landing-page-details'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { useCandidatePages } from './landing-pages-manager/use-candidate-pages'
import type { LandingPageCandidatesResponseBody } from '@/types/api-responses'
import { useRouter } from 'next/navigation'
import {
  type LandingPageAddType,
  toLandingPageItemInput,
  useLandingPageItemOptions,
} from '@/components/my/landing-pages-manager/options'
import {
  addFreeformLinkItem,
  addSingleLandingPageItem,
  addTopicGroupLandingPageItem,
} from '@/components/my/landing-pages-manager/controller-add-items'
import {
  moveDraftGroupEntry,
  moveDraftItem,
  removeDraftGroupEntry,
} from '@/components/my/landing-pages-manager/draft-item-actions'
import {
  deleteLandingPageEditorPage,
  persistDefaultLandingPage,
  persistLandingPageItems,
} from './landing-page-editor-persistence'
import type { LandingPageItem, LandingPageWithItems } from '@/types/landing-pages'

export function useLandingPageEditorController(
  initialPage: LandingPageWithItems,
  initialCandidates: LandingPageCandidatesResponseBody,
) {
  const t = useTranslations()
  const router = useRouter()
  const candidatePages = useCandidatePages(initialCandidates)
  const candidates = candidatePages.data.candidates
  const [page, setPage] = useState(initialPage)
  const [draftItems, setDraftItems] = useState<LandingPageItem[]>(initialPage.items)
  const [deleted, setDeleted] = useState(false)
  const [loading, setLoading] = useState(false)
  const details = useLandingPageDetails(page, setPage, loading, setLoading)
  const [addType, setAddType] = useState<LandingPageAddType>('link')
  const [selectedCandidateId, setSelectedCandidateId] = useState('')
  const [selectedTopicId, setSelectedTopicId] = useState('')
  const [selectedGroupReviewIds, setSelectedGroupReviewIds] = useState<string[]>([])
  const [selectedGroupReferralIds, setSelectedGroupReferralIds] = useState<string[]>([])
  const [linkLabel, setLinkLabel] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const itemOptions = useLandingPageItemOptions(candidates, draftItems, selectedTopicId)

  function handleSetAddType(value: LandingPageAddType) {
    setAddType(value)
    setSelectedCandidateId('')
    setSelectedTopicId('')
    setSelectedGroupReviewIds([])
    setSelectedGroupReferralIds([])
  }

  function handleSetSelectedTopicId(value: string) {
    setSelectedTopicId(value)
    setSelectedGroupReviewIds([])
    setSelectedGroupReferralIds([])
  }
  const itemLimit = candidatePages.data.item_limit
  const itemCount = draftItems.reduce(
    (count, item) => count + 1 + (item.type === 'topic_group' ? item.entries.length : 0),
    0,
  )
  const addedCount =
    addType === 'topic_group'
      ? 1 + selectedGroupReviewIds.length + selectedGroupReferralIds.length
      : 1
  function addItem() {
    if (itemCount + addedCount > itemLimit) return
    if (addType === 'link') {
      const added = addFreeformLinkItem({ label: linkLabel, url: linkUrl, setDraftItems })
      if (added) {
        setLinkLabel('')
        setLinkUrl('')
      }
      return
    }
    if (addType !== 'topic_group') {
      addSingleLandingPageItem({ addType, candidates, selectedCandidateId, setDraftItems })
      setSelectedCandidateId('')
      return
    }
    addTopicGroupLandingPageItem({
      candidates,
      itemOptions,
      onAdded: () => {
        setSelectedTopicId('')
        setSelectedGroupReviewIds([])
        setSelectedGroupReferralIds([])
      },
      selectedTopicId,
      selectedGroupReviewIds,
      selectedGroupReferralIds,
      setDraftItems,
    })
  }

  async function handleSaveItems() {
    if (loading) return
    setLoading(true)
    await persistLandingPageItems({
      t,
      pageId: page.id,
      draftItems,
      setPage,
      setDraftItems,
      setItemLimit: candidatePages.setItemLimit,
    })
    setLoading(false)
  }

  async function handleSetDefault() {
    if (loading) return
    setLoading(true)
    await persistDefaultLandingPage({ t, pageId: page.id, setPage })
    setLoading(false)
  }

  async function handleDelete() {
    if (loading) return
    setLoading(true)
    await deleteLandingPageEditorPage({
      t,
      pageId: page.id,
      onDeleted: () => {
        setDeleted(true)
        router.push('/my/landing-pages')
      },
      setLoading,
    })
  }

  const dirty =
    !deleted &&
    (details.changed ||
      JSON.stringify(draftItems.map(toLandingPageItemInput)) !==
        JSON.stringify(page.items.map(toLandingPageItemInput)))
  return {
    dirty,
    page,
    draftItems,
    loading,
    ...details,
    addType,
    selectedCandidateId,
    selectedTopicId,
    selectedGroupReviewIds,
    selectedGroupReferralIds,
    linkLabel,
    linkUrl,
    itemOptions,
    itemLimit,
    hasNextPage: candidatePages.data.page_info.has_next_page,
    loadingCandidates: candidatePages.loading,
    candidatesError: candidatePages.error,
    handleLoadMoreCandidates: candidatePages.loadMore,
    setSelectedCandidateId,
    setSelectedTopicId: handleSetSelectedTopicId,
    setSelectedGroupReviewIds,
    setSelectedGroupReferralIds,
    setLinkLabel,
    setLinkUrl,
    handleSetAddType,
    handleAddItem: addItem,
    handleSaveItems,
    handleSetDefault,
    handleDelete,
    moveItem: (index: number, direction: -1 | 1) =>
      setDraftItems(prev => moveDraftItem(prev, index, direction)),
    removeItem: (index: number) => setDraftItems(prev => prev.filter((_, i) => i !== index)),
    moveGroupEntry: (itemIndex: number, entryIndex: number, direction: -1 | 1) =>
      setDraftItems(prev => moveDraftGroupEntry(prev, itemIndex, entryIndex, direction)),
    removeGroupEntry: (itemIndex: number, entryIndex: number) =>
      setDraftItems(prev => removeDraftGroupEntry(prev, itemIndex, entryIndex)),
  }
}
