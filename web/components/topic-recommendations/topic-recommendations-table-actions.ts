'use client'

import { reportMissingExample } from './topic-recommendation-form-checks'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  approveTopicRecommendation,
  rejectTopicRecommendation,
  updateTopicRecommendation,
  withdrawTopicRecommendation,
} from '@/lib/api/client/topic-recommendations'
import { topicHref } from '@/lib/links/entity-href'
import onError, { onSuccess } from '@/lib/on-error'
import {
  buildEditableState,
  recommendationChanges,
  type EditableState,
  type TopicRecommendationEditablePostWithId,
} from './topic-recommendation-editable-state'
import type { TopicRecommendationTablePost } from './topic-recommendation-table-post'

export function useTopicRecommendationActions(orderedPostIds: string[]) {
  const t = useTranslations()
  const router = useRouter()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [baseline, setBaseline] = useState<EditableState | null>(null)
  const saved = useRef<EditableState | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  // ast-grep-ignore: web-row-swap-needs-focus -- TopicRecommendationDialog shows this form in a dialog
  const [editableState, setEditableState] = useState<EditableState | null>(null)
  const [withdrawnIds, setWithdrawnIds] = useState<Set<string>>(() => new Set())
  const [isSaving, setIsSaving] = useState(false)
  const quickSavingIdsRef = useRef(new Set<string>())

  function navigateToId(posts: Record<string, TopicRecommendationTablePost>, id: string) {
    const post = posts[id]
    if (post) openDialog(post)
  }

  function openDialog(post: TopicRecommendationTablePost) {
    selectedIdRef.current = post.id
    setSelectedId(post.id)
    const draft = buildEditableState(post)
    saved.current = draft
    setBaseline(draft)
    setEditableState(draft)
  }

  function closeDialog() {
    selectedIdRef.current = null
    setSelectedId(null)
    setEditableState(null)
  }

  function navigateToNextOrClose(
    posts: Record<string, TopicRecommendationTablePost>,
    currentId: string,
  ) {
    if (selectedIdRef.current !== currentId) return
    const idx = orderedPostIds.indexOf(currentId)
    const nextId =
      idx !== -1
        ? (orderedPostIds
            .slice(idx + 1)
            .find(id => posts[id]?.topic_recommendation?.status === 'pending') ?? null)
        : null
    if (nextId) {
      navigateToId(posts, nextId)
    } else {
      closeDialog()
    }
  }

  async function saveChanges(id: string, state: EditableState, action: 'save' | 'approve') {
    const original = saved.current
    if (!original) return
    const changes = recommendationChanges(original, state)
    if (action === 'approve' && Object.keys(changes).length === 0) return
    const { post } = await updateTopicRecommendation(id, changes)
    if (saved.current !== original || selectedIdRef.current !== id) return
    const updated = buildEditableState(post)
    saved.current = updated
    setBaseline(updated)
    setEditableState({ ...updated, rejection_reason: state.rejection_reason })
  }

  async function persistChanges(post: TopicRecommendationEditablePostWithId, state: EditableState) {
    if (reportMissingExample(t, state)) return
    setIsSaving(true)
    try {
      await saveChanges(post.id, state, 'save')
      onSuccess('Recommendation updated')
      router.refresh()
    } catch (err) {
      onError(err, { fallback: 'Failed to update recommendation' })
    } finally {
      setIsSaving(false)
    }
  }

  async function handleApprove(post: TopicRecommendationEditablePostWithId, state: EditableState) {
    if (reportMissingExample(t, state)) return
    setIsSaving(true)
    try {
      await saveChanges(post.id, state, 'approve')
      const result = await approveTopicRecommendation(post.id)
      onSuccess('Recommendation approved')
      closeDialog()
      router.push(
        topicHref({
          topic_type: result.topic_type ?? 'topic',
          id: result.topic_id,
          slug: result.topic_slug,
        }),
      )
      router.refresh()
    } catch (err) {
      onError(err, { fallback: 'Failed to approve recommendation' })
    } finally {
      setIsSaving(false)
    }
  }

  async function handleReject(
    posts: Record<string, TopicRecommendationTablePost>,
    post: TopicRecommendationEditablePostWithId,
    state: EditableState,
  ) {
    setIsSaving(true)
    try {
      await rejectTopicRecommendation(post.id, state.rejection_reason || undefined)
      onSuccess('Recommendation rejected')
      navigateToNextOrClose(posts, post.id)
      router.refresh()
    } catch (err) {
      onError(err, { fallback: 'Failed to reject recommendation' })
    } finally {
      setIsSaving(false)
    }
  }

  async function handleWithdraw(post: TopicRecommendationTablePost) {
    try {
      await withdrawTopicRecommendation(post.id)
      setWithdrawnIds(current => new Set(current).add(post.id))
      onSuccess(t('extracted.actions.recommendationWithdrawn_e9297938'))
      router.refresh()
    } catch (err) {
      onError(err, { fallback: t('extracted.actions.failedToWithdrawRecommendation_0a5230ae') })
    }
  }

  async function handleQuickApprove(post: TopicRecommendationTablePost) {
    if (quickSavingIdsRef.current.has(post.id)) return
    quickSavingIdsRef.current.add(post.id)
    try {
      await approveTopicRecommendation(post.id)
      onSuccess('Recommendation approved')
      router.refresh()
    } catch (err) {
      onError(err, { fallback: 'Failed to approve recommendation' })
    } finally {
      quickSavingIdsRef.current.delete(post.id)
    }
  }

  async function handleQuickReject(post: TopicRecommendationTablePost) {
    if (quickSavingIdsRef.current.has(post.id)) return
    quickSavingIdsRef.current.add(post.id)
    try {
      await rejectTopicRecommendation(post.id)
      onSuccess('Recommendation rejected')
      router.refresh()
    } catch (err) {
      onError(err, { fallback: 'Failed to reject recommendation' })
    } finally {
      quickSavingIdsRef.current.delete(post.id)
    }
  }

  return {
    selectedId,
    baseline,
    editableState,
    setEditableState,
    withdrawnIds,
    isSaving,
    navigateToId,
    openDialog,
    closeDialog,
    persistChanges,
    handleApprove,
    handleReject,
    handleWithdraw,
    handleQuickApprove,
    handleQuickReject,
  }
}
