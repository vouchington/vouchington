import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Model } from './use-eval-workspace'
import { getFormText } from '@/lib/form-data'
import { personalEvals } from '@/lib/api/client/personal-evals'
import {
  COMMUNITY_AUTOMOD_ACTIONS,
  communityAutomodActionLabel,
  isCommunityAutomodActionSetting,
} from '@/components/communities/community-automod-action-options'

export function Personal({ model }: { model: Model }) {
  const t = useTranslations()
  const { workspace, communityId, change, perform, reload } = model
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
          action={data =>
            change(
              () =>
                api.save(
                  getFormText(data, 'provider') ?? '',
                  getFormText(data, 'key')?.trim() ?? '',
                ),
              t('evals.keySaved'),
            )
          }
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
        <form
          className='grid gap-2'
          action={data =>
            perform(async () => {
              const action = getFormText(data, 'automodAction') ?? ''
              const { id } = await api.create(
                getFormText(data, 'rule') ?? '',
                getFormText(data, 'text') ?? '',
                data.has('matches'),
                isCommunityAutomodActionSetting(action) ? action : 'record_only',
              )
              await reload(id)
            }, t('evals.customExampleSavedChooseAPersonalKey'))
          }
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
            {t('extracted.communities.communityAutomodActionForm.automodAction_83211784')}
            <NativeSelect name='automodAction'>
              {COMMUNITY_AUTOMOD_ACTIONS.map(action => (
                <option
                  key={action}
                  value={action}
                >
                  {communityAutomodActionLabel(action, t)}
                </option>
              ))}
            </NativeSelect>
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
          <Button
            variant='outline'
            type='submit'
          >
            {t('evals.createCustomSet')}
          </Button>
        </form>
      )}
    </section>
  )
}
