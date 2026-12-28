import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { hasEditedText } from '@/lib/forms/has-edited-text'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Model } from './use-eval-workspace'
import { getFormText } from '@/lib/form-data'
import { personalEvals } from '@/lib/api/client/personal-evals'
import { useState } from 'react'
import { CommunityRuleAction } from '@/components/communities/community-rule-action'
import type { CommunityAutomodActionSetting } from '@/types/api-responses'

export function Personal({ model }: { model: Model }) {
  const t = useTranslations()
  const { workspace, communityId, change, perform, reload } = model
  const [automodAction, setAutomodAction] = useState<CommunityAutomodActionSetting>('record_only')
  const [dirty, setDirty] = useState(false)
  if (!communityId || !workspace.can_write || !workspace.enabled) return null
  const api = personalEvals(communityId)
  return (
    <section className='space-y-3'>
      {!workspace.slot && <p>{t('evals.noActiveSlotClaimOneInModeration')}</p>}
      {workspace.quota && <p>{t('evals.communityRunQuotaExhaustedPersonalRunsRemain')}</p>}
      {!model.suite && !workspace.keys.length && <p>{t('evals.noPersonalKeySaved')}</p>}
      <details className='rounded-lg border p-4'>
        <summary>{t('evals.personalProviderKeys')}</summary>
        <p>{t('evals.yourProviderReceivesPublicOrCustomExamples')}</p>
        {workspace.keys.map(key => (
          <Button
            variant='outline'
            key={key.id}
            type='button'
            onClick={() => change(() => api.remove(key.id), t('evals.keyRemoved'))}
          >
            {t('evals.remove', { provider: key.provider, digits: key.last_four })}
          </Button>
        ))}
        <form
          className='flex flex-wrap gap-2'
          // Not `action=`: React resets an action form even when the save fails.
          onSubmit={event => {
            event.preventDefault()
            const form = event.currentTarget
            const data = new FormData(form)
            change(async () => {
              await api.save(
                getFormText(data, 'provider') ?? '',
                getFormText(data, 'key')?.trim() ?? '',
              )
              form.reset()
            }, t('evals.keySaved'))
          }}
        >
          <Label className='grid gap-1.5'>
            {t('evals.provider')}{' '}
            <NativeSelect name='provider'>
              <option value='openai'>OpenAI</option>
              <option value='openrouter'>OpenRouter</option>
              <option value='gemini'>Gemini</option>
            </NativeSelect>
          </Label>
          <Label className='grid gap-1.5'>
            {t('evals.apiKey')}{' '}
            <Input
              required
              name='key'
              autoComplete='off'
              type='password'
            />
          </Label>
          <Button
            variant='outline'
            type='submit'
          >
            {t('evals.saveKey')}
          </Button>
        </form>
      </details>
      {!workspace.slot && workspace.keys.length > 0 && (
        <div className='grid gap-2'>
          {/* Outside the form: a form reset would return the radio group to its first value. */}
          <CommunityRuleAction
            value={automodAction}
            onChange={setAutomodAction}
            disabled={model.pending}
          />
          <form
            className='grid gap-2'
            onChange={event => setDirty(hasEditedText(event.currentTarget))}
            onReset={() => setDirty(false)}
            // Not `action=`: React resets an action form even when the create fails.
            onSubmit={event => {
              event.preventDefault()
              const form = event.currentTarget
              const data = new FormData(form)
              perform(async () => {
                const { id } = await api.create(
                  getFormText(data, 'rule') ?? '',
                  getFormText(data, 'text') ?? '',
                  data.has('matches'),
                  automodAction,
                )
                form.reset()
                await reload(id)
              }, t('evals.customExampleSavedChooseAPersonalKey'))
            }}
          >
            <Label className='grid gap-1.5'>
              {t('evals.customText')}
              <Textarea
                name='text'
                required
                maxLength={10000}
              />
            </Label>
            <Label className='grid gap-1.5'>
              {t('evals.rule')}
              <Input
                name='rule'
                required
                maxLength={10000}
              />
            </Label>
            <Label className='flex items-center gap-2'>
              <Input
                className='size-4'
                type='checkbox'
                name='matches'
              />{' '}
              {t('evals.expectedMatch')}
            </Label>
            <UnsavedChangesGuard dirty={dirty} />
            <Button
              variant='outline'
              type='submit'
            >
              {t('evals.createCustomSet')}
            </Button>
          </form>
        </div>
      )}
    </section>
  )
}
