'use client'

import { useRef, useState } from 'react'
import {
  toBuiltInExperienceTemplateKey,
  type BuiltInExperienceTemplateKey,
} from '@ts-shared/experiences'
import type { FinancialProfile } from '@/types/my'
import type { Post } from '@/types/posts'
import type { Topic } from '@/types/topics'
import {
  prepareDataForVertical,
  selectExperiencePrimaryTopic,
  type StructuredDataState,
} from './experience-fields-state'

export function useExperienceReportFormat({
  data,
  templateKey,
  profile,
  savedExperience,
  onTemplateChange,
  onChange,
  onSaveToProfileChange,
  clearErrors,
}: {
  data: StructuredDataState
  templateKey: BuiltInExperienceTemplateKey | null
  profile?: FinancialProfile | null
  savedExperience?: Pick<Post, 'experience_template_key' | 'structured_data'>
  onTemplateChange: (key: BuiltInExperienceTemplateKey | null) => void
  onChange: (data: StructuredDataState) => void
  onSaveToProfileChange: (save: boolean) => void
  clearErrors: () => void
}) {
  const tags = (data.topic_ids ?? []) as string[]
  const topicTemplateKey =
    data.topic_template_key === undefined
      ? templateKey
      : toBuiltInExperienceTemplateKey(data.topic_template_key)
  const [templateDropped, setTemplateDropped] = useState(false)
  const formatDrafts = useRef(new Map<BuiltInExperienceTemplateKey | null, StructuredDataState>())
  const prefersFreeForm = useRef(savedExperience?.experience_template_key === null)
  const savedData = savedExperience?.structured_data as StructuredDataState | undefined
  const sameSavedTopic =
    tags.length > 0 && (savedData?.topic_ids as string[] | undefined)?.[0] === tags[0]
  const savedTemplateKey = toBuiltInExperienceTemplateKey(savedExperience?.experience_template_key)
  const sameSavedReport = sameSavedTopic && savedTemplateKey === templateKey
  const retainedTemplateKey =
    sameSavedTopic && savedTemplateKey !== topicTemplateKey ? savedTemplateKey : null

  function changeReportFormat(nextKey: BuiltInExperienceTemplateKey | null) {
    if (nextKey === templateKey || tags.length === 0) return
    prefersFreeForm.current = nextKey === null
    const defaults =
      nextKey === 'credit_card' || nextKey === 'bank_account'
        ? prepareDataForVertical(nextKey, {}, profile)
        : {}
    const alternate = formatDrafts.current.get(nextKey)
    formatDrafts.current.set(templateKey, data)
    onTemplateChange(nextKey)
    onChange({
      ...(alternate ?? defaults),
      topic_ids: data.topic_ids,
      topic_name: data.topic_name,
      topic_names: data.topic_names,
      primary_topic_type: data.primary_topic_type,
      topic_template_key: topicTemplateKey,
      application_date: data.application_date,
      occurred_precision: data.occurred_precision,
    })
    onSaveToProfileChange(false)
    clearErrors()
  }

  function handlePrimaryTopicChange(id: string, name: string, topic?: Topic) {
    clearErrors()
    formatDrafts.current.clear()
    const selected = selectExperiencePrimaryTopic(
      data,
      templateKey,
      id,
      name,
      topic?.experience_template_key,
      profile,
      prefersFreeForm.current,
    )
    if (id) {
      if (selected.data.topic_template_key) setTemplateDropped(false)
      else if (templateKey) setTemplateDropped(true)
      onTemplateChange(selected.templateKey)
    }
    onChange({ ...selected.data, primary_topic_type: topic?.topic_type })
  }

  return {
    topicTemplateKey,
    retainedTemplateKey,
    showFreeFormNotice:
      templateDropped && tags.length > 0 && !topicTemplateKey && !retainedTemplateKey,
    hideAttempt: sameSavedReport && savedData?.attempt == null,
    hideDate: sameSavedReport && savedData?.application_date == null,
    changeReportFormat,
    handlePrimaryTopicChange,
    clearDrafts: () => formatDrafts.current.clear(),
  }
}
