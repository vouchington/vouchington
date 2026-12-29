import { useTopicDetailActions } from './use-topic-detail-actions'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useEffectEvent, useEffect, useReducer, useRef, useState } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import {
  fetchTopic,
  getTopicTypeAttributes,
  updateTopic,
  updateTopicTypeAttributes,
} from '@/lib/api/client/topics'
import { topicManagementHref } from '@/lib/links/entity-href'
import { getTopicTypeSlug } from '@/types/topics'
import { loadTopicEditState } from './load-topic-edit-state'
import {
  initialTopicEditState,
  programReferences,
  resolveTypeAttributeNames,
  type SavedAttributes,
  type TopicEditState,
  type TypeAttributes,
  validTopicTypeSlugs,
} from './topic-edit-model'
import { useTopicImageActions } from './use-topic-image-actions'

interface Router {
  replace: (href: string) => void
}
type Action = Partial<TopicEditState> | ((state: TopicEditState) => Partial<TopicEditState>)

function reducer(state: TopicEditState, action: Action): TopicEditState {
  return { ...state, ...(typeof action === 'function' ? action(state) : action) }
}

export function useTopicEditPage(
  id: string,
  topicType: string,
  router: Router,
  initialData?: Partial<TopicEditState>,
) {
  const t = useTranslations()
  const loadFailureMessage = useEffectEvent(() => t('shared.requestError.topicLoad'))
  const [state, dispatch] = useReducer(reducer, { ...initialTopicEditState, ...initialData })
  const details = useTopicDetailActions(id, state, dispatch)
  const resetSnapshot = useEffectEvent(details.resetSnapshot)
  const initialIdRef = useRef(id)
  const hasInitialDataRef = useRef(initialData !== undefined)
  const hasLeftInitialIdRef = useRef(false)
  const isValidTopicType = validTopicTypeSlugs.has(topicType)
  const imageActions = useTopicImageActions({ dispatch, id })
  const typeScope = `${id}\0${topicType}`
  const [syncedTypeScope, setSyncedTypeScope] = useState(typeScope)
  if (syncedTypeScope !== typeScope) {
    setSyncedTypeScope(typeScope)
    dispatch({ typeSaving: false })
  }

  useEffect(() => {
    if (id !== initialIdRef.current) hasLeftInitialIdRef.current = true
    if (hasInitialDataRef.current && !hasLeftInitialIdRef.current) return undefined
    if (!isValidTopicType) return undefined
    const lifetime = new AbortController()
    void loadTopicEditState(id, loadFailureMessage()).then(nextState => {
      if (lifetime.signal.aborted) return
      resetSnapshot(nextState)
      dispatch(nextState)
    })
    return () => {
      lifetime.abort()
    }
  }, [id, isValidTopicType])
  const handleTypeSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    dispatch({ typeSaving: true })
    let keepSavingThroughNavigation = false
    try {
      const { topic: updated } = await updateTopic(id, {
        topic_type: state.topicTypeValue || undefined,
      })
      const mergedTopic = { ...state.topic!, ...updated }
      dispatch(s =>
        s.topic?.id === id ? { topic: { ...s.topic, topic_type: mergedTopic.topic_type } } : {},
      )
      onSuccess('Topic type updated')
      const updatedTypeSlug = getTopicTypeSlug(updated.topic_type ?? 'topic')
      if (updatedTypeSlug !== topicType) {
        keepSavingThroughNavigation = true
        router.replace(topicManagementHref(mergedTopic, 'settings'))
      }
    } catch (err) {
      onError(err, {
        fallback: 'Failed to update topic type',
        tags: { form: 'admin-topic-type' },
      })
    } finally {
      if (!keepSavingThroughNavigation) dispatch({ typeSaving: false })
    }
  }

  const handleTypeAttrSubmit = async (
    data: TypeAttributes,
  ): Promise<SavedAttributes | undefined> => {
    const original = state.topic
    const currentType = original?.topic_type
    if (!original || !currentType || currentType === 'topic') return
    dispatch({ typeAttrSaving: true })
    const { rewards_program_id, referral_program_id, ...attributes } = data
    let programs: ReturnType<typeof programReferences> | undefined
    let updated = state.typeAttributes
    let programsOnly = false
    try {
      // Program links live on the topic. Save them before a status that may reference them.
      if (rewards_program_id !== undefined || referral_program_id !== undefined) {
        const { topic } = await updateTopic(id, {
          ...(rewards_program_id !== undefined && { rewards_program_id }),
          ...(referral_program_id !== undefined && { referral_program_id }),
        })
        programs = programReferences(topic)
      }
      if (!programs || Object.keys(attributes).length) {
        updated = await updateTopicTypeAttributes<TypeAttributes>(
          id,
          getTopicTypeSlug(currentType),
          attributes,
        )
      }
    } catch (err) {
      onError(err, {
        fallback: 'Failed to update type attributes',
        tags: { form: 'admin-topic-attrs' },
      })
      if (!programs) {
        dispatch({ typeAttrSaving: false })
        return
      }
      programsOnly = true
    }
    try {
      // A single PATCH only returns its own half of the editor.
      if (!programs) {
        const hasProgramFields = ['card', 'referral_program', 'rewards_program_status'].includes(
          currentType,
        )
        const latest = hasProgramFields ? await fetchTopic(id).catch(() => null) : original
        programs = programReferences(latest ?? original)
      } else if (!programsOnly && !Object.keys(attributes).length) {
        updated = await getTopicTypeAttributes<TypeAttributes>(
          id,
          getTopicTypeSlug(currentType),
        ).catch(() => updated)
      }
      const typeAttributes = { ...updated, ...programs }
      const typeAttributeNames = await resolveTypeAttributeNames(
        typeAttributes,
        async topicId => (await fetchTopic(topicId))?.name,
      )
      dispatch(s =>
        s.topic?.id === id
          ? { typeAttributes, typeAttributeNames, topic: { ...s.topic, ...programs } }
          : {},
      )
      if (!programsOnly) onSuccess('Type attributes updated')
      return { typeAttributes, typeAttributeNames, programsOnly }
    } finally {
      dispatch({ typeAttrSaving: false })
    }
  }

  const setNoindex = (is_noindexed: boolean) =>
    dispatch(s => (s.topic ? { topic: { ...s.topic, is_noindexed } } : {}))
  const setAllowReviews = (should_allow_reviews: boolean) =>
    dispatch(s => (s.topic ? { topic: { ...s.topic, should_allow_reviews } } : {}))

  const setLogoSaving = (logoSaving: boolean) => dispatch({ logoSaving })
  const setHeroSaving = (heroSaving: boolean) => dispatch({ heroSaving })
  const setTopicTypeValue = (topicTypeValue: string) => dispatch({ topicTypeValue })
  const setSpendingFrequency = (spendingFrequency: string) => dispatch({ spendingFrequency })
  const setIsForeignTransaction = (isForeignTransaction: boolean) =>
    dispatch({ isForeignTransaction })

  return {
    handlers: {
      ...details.handlers,
      handleTypeAttrSubmit,
      handleTypeSubmit,
      ...imageActions,
      setAllowReviews,
      setHeroSaving,
      setIsForeignTransaction,
      setLogoSaving,
      setNoindex,
      setSpendingFrequency,
      setTopicTypeValue,
    },
    isValidTopicType,
    state,
  }
}
