'use client'

import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useId } from 'react'
import { CommunityRuleTextTip } from './community-rule-text-tip'

interface Props {
  value: string
  onChange: (value: string) => void
  disabled: boolean
}

export function CommunityAgentPromptEditText({ value, onChange, disabled }: Props) {
  const t = useTranslations()
  const tipId = useId()
  return (
    <>
      <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CommunityAgentPromptItemActions holds the guard
        value={value}
        onChange={e => onChange(e.target.value)}
        rows={4}
        disabled={disabled}
        aria-label={t('extracted.communities.communityAgentPromptItem.editAgentPrompt_519966b7')}
        aria-describedby={tipId}
      />
      <CommunityRuleTextTip id={tipId} />
    </>
  )
}
