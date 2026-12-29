'use client'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { hasEditedText } from '@/lib/forms/has-edited-text'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { useState } from 'react'
import { CommunityRuleAction } from './community-rule-action'
import type { CommunityAutomodActionSetting } from '@/types/api-responses'

export function CustomEvalSuite({
  busy,
  create,
}: {
  busy: boolean
  create: (
    rule: string,
    text: string,
    matches: boolean,
    automodAction: CommunityAutomodActionSetting,
    form: HTMLFormElement,
  ) => void
}) {
  const t = useTranslations()
  const [automodAction, setAutomodAction] = useState<CommunityAutomodActionSetting>('record_only')
  const [dirty, setDirty] = useState(false)
  return (
    <div className='space-y-2'>
      {/* Outside the form: a form reset would return the radio group to its first value. */}
      <CommunityRuleAction
        value={automodAction}
        onChange={setAutomodAction}
        disabled={busy}
      />
      <form
        className='space-y-2'
        onChange={event => setDirty(hasEditedText(event.currentTarget))}
        // The page resets the form once the case is saved.
        onReset={() => setDirty(false)}
        onSubmit={event => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          const rule = data.get('rule')
          const sample = data.get('sample')
          if (typeof rule !== 'string' || typeof sample !== 'string') return
          const form = event.currentTarget
          create(rule, sample, data.has('matches'), automodAction, form)
        }}
      >
        <Label>
          {t('extracted.communities.personalEvals.rule')}
          <Textarea
            name='rule'
            required
            maxLength={10000}
            disabled={busy}
          />
        </Label>
        <Label>
          {t('extracted.communities.personalEvals.sample')}
          <Textarea
            name='sample'
            required
            maxLength={10000}
            disabled={busy}
          />
        </Label>
        <Label className='flex items-center gap-2'>
          <Checkbox
            name='matches'
            disabled={busy}
          />
          {t('extracted.communities.personalEvals.matches')}
        </Label>
        <UnsavedChangesGuard dirty={dirty} />
        <Button
          type='submit'
          disabled={busy}
        >
          {t('extracted.communities.personalEvals.create')}
        </Button>
      </form>
    </div>
  )
}
