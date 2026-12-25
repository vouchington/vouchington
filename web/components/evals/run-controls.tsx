import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { servesPrompt } from '@/lib/api/client/personal-evals'
import type { Model } from './use-eval-workspace'
import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { evals, EvalValidationError } from '@/lib/api/client/evals'
import type { Workspace, Suite } from '@/types/evals'

export function RunControls({
  workspace,
  suite,
  community,
  prompt,
  platformEligible,
  model,
  change,
}: {
  workspace: Workspace
  suite: Suite
  community: boolean
  prompt?: string
  platformEligible: boolean
  model: Pick<Model, 'choose' | 'handleMoreVersions'>
  change: (task: () => Promise<unknown>, message: string) => void
}) {
  const t = useTranslations()
  const locale = useUiLocale()
  const { prompt_id: active } = suite
  const provider =
    prompt === active ? suite.active_provider : suite.versions.find(v => v.id === prompt)?.provider
  const keys = workspace.keys.filter(key => servesPrompt(key.provider, provider))
  const blocked = !workspace.slot
    ? t('evals.noActiveClassifierSlot')
    : workspace.quota
      ? t('evals.communityRunQuotaExhausted')
      : null
  return (
    <div className='space-y-3'>
      {blocked && !community && <p>{blocked}</p>}
      {!active && <p>{t('evals.noActivePromptForThisClassifier')}</p>}
      {!suite.has_cases && (
        <p>
          {suite.skipped_case_count > 0
            ? t('evals.noSavedCaseCanRun')
            : t('evals.addACaseToStartARun')}
        </p>
      )}
      {prompt && (
        <Label className='grid gap-1.5'>
          {t('evals.prompt')}{' '}
          <NativeSelect
            name='prompt'
            value={prompt}
            onChange={event => model.choose(event.target.value)}
          >
            {active && <option value={active}>{t('evals.active')}</option>}
            {suite.versions.map(v => (
              <option
                key={v.id}
                value={v.id}
              >
                {community ? t('evals.version') : t('evals.draft')} ·{' '}
                {new Date(v.created_at).toLocaleString(locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'UTC',
                })}{' '}
                UTC
              </option>
            ))}
          </NativeSelect>
        </Label>
      )}
      <ListContinuation isShown={Boolean(suite.versions_next_cursor)}>
        <Button
          variant='outline'
          type='button'
          onClick={model.handleMoreVersions}
        >
          {t('evals.moreVersions')}
        </Button>
      </ListContinuation>
      {prompt && !platformEligible && <p>{t('evals.platformRunsAndPilotsAreUnavailableFor')}</p>}
      {!blocked && platformEligible && suite.has_cases && prompt && (
        <form
          className='flex flex-wrap items-center gap-2'
          // Not `action=`: React resets an action form even when the request fails.
          onSubmit={event => {
            event.preventDefault()
            const form = event.currentTarget
            const compare = new FormData(form).has('compare')
            change(async () => {
              if (compare && active === prompt)
                throw new EvalValidationError(t('evals.chooseADraftToCompareAgainstThe'))
              await evals.start(
                suite.id,
                compare && active && active !== prompt ? [prompt, active] : [prompt],
              )
              form.reset()
            }, t('evals.runQueuedRefreshResultsToCheckFor'))
          }}
        >
          {!community && active && suite.active_platform_eligible && suite.versions.length > 0 && (
            <Label className='flex items-center gap-2'>
              <Input
                className='size-4'
                type='checkbox'
                name='compare'
              />{' '}
              {t('evals.compareADraftAgainstTheActivePrompt')}
            </Label>
          )}
          <Button type='submit'>{t('evals.startFullRun')}</Button>
        </form>
      )}
      {community &&
        (!keys.length ? (
          <p>{t('evals.noMatchingPersonalKeySavedForThis')}</p>
        ) : !suite.personal_allowed ? (
          <p>{t('evals.personalKeysRequirePublicPostsOrCustom')}</p>
        ) : (
          prompt &&
          suite.has_cases &&
          keys.map(k => (
            <Button
              variant='outline'
              type='button'
              key={k.id}
              onClick={() =>
                change(
                  () => evals.start(suite.id, [prompt], undefined, k.id),
                  t('evals.personalRunQueued'),
                )
              }
            >
              {t('evals.runWith', { provider: k.provider, digits: k.last_four })}
            </Button>
          ))
        ))}
    </div>
  )
}
