'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Button } from '@/components/ui/button'
import { CommunityRuleAction } from './community-rule-action'
import { CommunityRuleTextTip } from './community-rule-text-tip'
import { Textarea } from '@/components/ui/textarea'
import {
  createCommunityAgentPrompt,
  type CommunityAgentPrompt,
} from '@/lib/api/client/community-agent-prompts'
import onError, { onSuccess } from '@/lib/on-error'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  communitySlug: string
  onPromptCreated?: (prompt: CommunityAgentPrompt) => void
}

export function CommunityAgentPromptForm({ communitySlug, onPromptCreated }: Props) {
  const t = useTranslations()
  const router = useRouter()
  const [action, setAction] = useState<CommunityAgentPrompt['automod_action']>('record_only')
  const [prompt, setPrompt] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [isPending, startPending] = useTransition()
  const [isRefreshing, startRefreshing] = useTransition()

  async function handleSubmit() {
    if (prompt.trim().length === 0) {
      setValidationError(
        t('extracted.communities.communityAgentPromptForm.promptIsRequired_f7f8a443'),
      )
      return
    }
    if (prompt.length > 10_000) {
      setValidationError(
        t('extracted.communities.communityAgentPromptForm.promptMust10000CharactersOr_75c1685f'),
      )
      return
    }
    setValidationError(null)
    startPending(async () => {
      try {
        const created = await createCommunityAgentPrompt(communitySlug, {
          prompt,
          automod_action: action,
        })
        setPrompt('')
        setAction('record_only')
        onPromptCreated?.(created.community_agent_prompt)
        onSuccess(t('extracted.communities.communityAgentPromptForm.promptCreated_8ce11e7a'))
        startRefreshing(() => router.refresh())
      } catch (err) {
        onError(err, {
          fallback: t(
            'extracted.communities.communityAgentPromptForm.failedToCreatePrompt_fdf3ab4f',
          ),
        })
      }
    })
  }

  const disabled = isPending || isRefreshing
  const validationErrorId = 'community-agent-prompt-validation-error'
  const tipId = 'community-agent-prompt-tip'

  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        void handleSubmit()
      }}
      data-pw='community-agent-prompt-form'
      className='space-y-2'
    >
      <UnsavedChangesGuard dirty={prompt !== ''} />
      <Textarea
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        placeholder={t(
          'extracted.communities.communityAgentPromptForm.enterAgentPromptText110_04bb33f8',
        )}
        rows={4}
        disabled={disabled}
        aria-label={t('extracted.communities.communityAgentPromptForm.newAgentPrompt_88efd7a8')}
        aria-invalid={validationError ? 'true' : undefined}
        aria-describedby={validationError ? `${tipId} ${validationErrorId}` : tipId}
      />
      <CommunityRuleTextTip id={tipId} />
      <CommunityRuleAction
        value={action}
        onChange={setAction}
        disabled={disabled}
      />
      {validationError ? (
        <p
          id={validationErrorId}
          role='alert'
          className='text-sm text-destructive'
        >
          {validationError}
        </p>
      ) : null}
      <Button
        data-pw='community-agent-prompt-form-create-prompt'
        type='submit'
        size='touch'
        disabled={disabled}
      >
        {isPending
          ? t('extracted.communities.communityAgentPromptForm.creating_c79ed949')
          : t('extracted.communities.communityAgentPromptForm.createPrompt_b05071bf')}
      </Button>
    </form>
  )
}
