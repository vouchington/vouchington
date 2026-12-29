import { useRef } from 'react'
import { getFormText } from '@/lib/form-data'
import { changedFields } from '@/lib/changed-fields'
import { updateTopic, updateSpendingCategoryAttributes } from '@/lib/api/client/topics'
import onError, { onSuccess } from '@/lib/on-error'
import type { TopicEditState } from './topic-edit-model'

function editSnapshot(state: Partial<TopicEditState>) {
  return {
    basic: { name: state.topic?.name ?? '', markdown: state.topic?.markdown ?? '' },
    flags: {
      is_noindexed: state.topic?.is_noindexed,
      should_allow_reviews: state.topic?.should_allow_reviews,
    },
    spending: {
      is_foreign_transaction: state.isForeignTransaction ?? false,
      default_spending_frequency: state.spendingFrequency || undefined,
    },
  }
}

export function useTopicDetailActions(
  id: string,
  state: TopicEditState,
  dispatch: (
    change: Partial<TopicEditState> | ((s: TopicEditState) => Partial<TopicEditState>),
  ) => void,
) {
  const snapshot = useRef(editSnapshot(state))
  function resetSnapshot(next: Partial<TopicEditState>) {
    snapshot.current = editSnapshot(next)
  }
  const handleBasicSubmit = async (e: React.SubmitEvent<HTMLFormElement>, onSaved?: () => void) => {
    e.preventDefault()
    dispatch({ basicSaving: true })
    try {
      const formData = new FormData(e.currentTarget)
      const saved = snapshot.current
      const draft = {
        name: getFormText(formData, 'name') ?? saved.basic.name,
        markdown: getFormText(formData, 'markdown') ?? saved.basic.markdown,
      }
      const changes = changedFields(saved.basic, draft)
      const { topic } = await updateTopic(id, changes)
      const basic = { name: topic.name, markdown: topic.markdown ?? '' }
      saved.basic = basic
      dispatch(s => (s.topic?.id === id ? { topic: { ...s.topic, ...basic } } : {}))
      onSaved?.()
      onSuccess('Basic info updated')
    } catch (err) {
      onError(err, {
        fallback: 'Failed to update basic info',
        tags: { form: 'admin-topic-basic' },
      })
    } finally {
      dispatch({ basicSaving: false })
    }
  }
  const handleSpendingSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    dispatch({ spendingSaving: true })
    try {
      const saved = snapshot.current
      const draft = editSnapshot(state).spending
      const updated = await updateSpendingCategoryAttributes(
        id,
        changedFields(saved.spending, draft),
      )
      const spending = {
        is_foreign_transaction: updated.is_foreign_transaction === true,
        default_spending_frequency:
          typeof updated.default_spending_frequency === 'string'
            ? updated.default_spending_frequency
            : undefined,
      }
      saved.spending = spending
      dispatch(s =>
        s.topic?.id === id
          ? {
              isForeignTransaction:
                s.isForeignTransaction === state.isForeignTransaction
                  ? spending.is_foreign_transaction
                  : s.isForeignTransaction,
              spendingFrequency:
                s.spendingFrequency === state.spendingFrequency
                  ? (spending.default_spending_frequency ?? '')
                  : s.spendingFrequency,
            }
          : {},
      )
      onSuccess('Spending category updated')
    } catch (err) {
      onError(err, {
        fallback: 'Failed to update spending category',
        tags: { form: 'admin-topic-spending' },
      })
    } finally {
      dispatch({ spendingSaving: false })
    }
  }

  const handleFlagsSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!state.topic) return
    dispatch({ flagsSaving: true })
    try {
      const saved = snapshot.current
      const draft = editSnapshot(state).flags
      const { topic: updated } = await updateTopic(id, changedFields(saved.flags, draft))
      const flags = {
        is_noindexed: updated.is_noindexed,
        should_allow_reviews: updated.should_allow_reviews,
      }
      saved.flags = flags
      dispatch(s =>
        s.topic?.id === id
          ? { topic: { ...s.topic, ...flags, ...changedFields(draft, editSnapshot(s).flags) } }
          : {},
      )
      onSuccess('Visibility settings updated')
    } catch (err) {
      onError(err, {
        fallback: 'Failed to update visibility settings',
        tags: { form: 'admin-topic-flags' },
      })
    } finally {
      dispatch({ flagsSaving: false })
    }
  }

  return { resetSnapshot, handlers: { handleBasicSubmit, handleFlagsSubmit, handleSpendingSubmit } }
}
