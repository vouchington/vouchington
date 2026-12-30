import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Card } from '@/components/ui/card'
import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'
import { evalSetName } from '@/lib/i18n/code-labels/eval-set'
import type { Model } from './use-eval-workspace'
import { Stamp, Status } from './display'
import { NewSet } from './new-set'
import { SetIdentity } from './set-identity'
import { Personal } from './personal'
import type { Suite } from '@/types/evals'

function SetRow({ row, open }: { row: Suite; open: () => void }) {
  const t = useTranslations()
  const locale = useUiLocale()
  return (
    <li className='grid gap-3 border-t p-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)]'>
      <div className='min-w-0 wrap-anywhere'>
        <Button
          type='button'
          variant='link'
          className='h-auto whitespace-normal p-0 text-left text-base font-semibold text-foreground'
          onClick={open}
        >
          {evalSetName(row, t)}
        </Button>
        <SetIdentity suite={row} />
      </div>
      <dl className='grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4 [&_dt]:text-muted-foreground'>
        <div>
          <dt>{t('evals.cases')}</dt>
          <dd>
            {row.case_count}
            {row.skipped_case_count > 0 && (
              <span className='block text-muted-foreground'>
                {t('evals.casesNotRunning', { count: row.skipped_case_count })}
              </span>
            )}
          </dd>
        </div>
        <div className='min-w-0 wrap-anywhere'>
          <dt>{t('evals.activeModel')}</dt>
          <dd>
            {row.active_model ?? '—'}
            {row.active_prompt_created_at && (
              <span className='block [&>time]:whitespace-normal'>
                <Stamp value={row.active_prompt_created_at} />
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>{t('evals.lastRun')}</dt>
          <dd>{row.last_status ? <Status value={row.last_status} /> : '—'}</dd>
        </div>
        <div>
          <dt>{t('evals.precisionFloor')}</dt>
          <dd>
            {row.grader_kind === 'classifier' || row.grader_kind === 'story_choice'
              ? row.precision_floor.toLocaleString(locale, {
                  style: 'percent',
                  maximumFractionDigits: 2,
                })
              : '—'}
          </dd>
        </div>
      </dl>
    </li>
  )
}

export function Sets({ model }: { model: Model }) {
  const t = useTranslations()
  const { workspace, communityId, write, perform, reload, cursor, open } = model
  const create = write && workspace.slot ? <NewSet model={model} /> : null
  const empty = !workspace.results.length
  return (
    <>
      <Card className='overflow-hidden'>
        <div className='flex flex-wrap items-center justify-between gap-3 p-4'>
          <h2 className='text-lg font-semibold'>{t('evals.evaluationSets')}</h2>
          {!empty && create}
        </div>
        {empty ? (
          <div className='grid justify-items-start gap-3 border-t p-4'>
            <p className='font-medium'>{t('evals.noEvaluationSetsYet')}</p>
            <p className='max-w-prose text-muted-foreground'>{t('evals.setExplanation')}</p>
            {create}
          </div>
        ) : (
          <ul aria-label={t('evals.evaluationSets')}>
            {workspace.results.map(row => (
              <SetRow
                key={row.id}
                row={row}
                open={() => perform(() => open(row))}
              />
            ))}
          </ul>
        )}
        <div className='flex justify-center gap-2 border-t p-4 empty:hidden'>
          <ListContinuation
            isShown={Boolean(cursor)}
            endLabel={t('evals.newestSets')}
          >
            <Button
              variant='outline'
              type='button'
              onClick={() => perform(() => reload())}
            >
              {t('evals.newestSets')}
            </Button>
          </ListContinuation>
          <ListContinuation isShown={Boolean(workspace.page_info.end_cursor)}>
            <Button
              variant='outline'
              type='button'
              onClick={() =>
                perform(() => reload(undefined, workspace.page_info.end_cursor ?? undefined))
              }
            >
              {t('evals.olderSets')}
            </Button>
          </ListContinuation>
        </div>
      </Card>
      {communityId && <Personal model={model} />}
    </>
  )
}
