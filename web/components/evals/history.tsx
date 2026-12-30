import { useTranslations } from '@/lib/i18n/use-translations'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { armName } from './arm-name'
import { RunList } from './run-list'
import { Card } from '@/components/ui/card'
import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'
import { evals } from '@/lib/api/client/evals'
import type { Model } from './use-eval-workspace'
import { Results } from './results'
import { Calibration } from './curve'
export function History({ model }: { model: Model }) {
  const t = useTranslations()
  const {
    selection,
    setSelection,
    report,
    setReport,
    cursor,
    suite,
    write,
    global,
    perform,
    reload,
    change,
  } = model
  if (!suite || !selection) return null
  return (
    <Card className='space-y-4 p-4'>
      <div className='flex items-center gap-3'>
        {/* A pilot started from a case lands here, where its button no longer shows. */}
        <h3
          ref={focusIfLost}
          tabIndex={-1}
          className='font-semibold'
        >
          {t('evals.runHistory')}
        </h3>
        <Button
          variant='outline'
          type='button'
          onClick={() => perform(() => reload(suite.id, cursor))}
        >
          {t('evals.refreshResults')}
        </Button>
      </div>
      {selection.history.results.length === 0 ? (
        <p>{t('evals.noRunsYet')}</p>
      ) : (
        <RunList
          runs={selection.history.results}
          selected={report?.run.id}
          show={run =>
            perform(async () => setReport({ run, detail: await evals.detail(suite.id, run.id) }))
          }
        />
      )}
      <div className='flex justify-center empty:hidden'>
        <ListContinuation isShown={Boolean(selection.history.page_info.end_cursor)}>
          <Button
            variant='outline'
            type='button'
            onClick={() =>
              perform(async () =>
                setSelection({
                  ...selection,
                  history: await evals.history(
                    suite.id,
                    selection.history.page_info.end_cursor ?? undefined,
                  ),
                }),
              )
            }
          >
            {t('evals.olderRuns')}
          </Button>
        </ListContinuation>
      </div>
      {report && (
        <>
          <Results
            run={report.run}
            detail={report.detail}
          />
          {report.run.arms.map((arm, i) => (
            <div
              key={arm.prompt_version_id}
              className='flex flex-wrap gap-2'
            >
              {(suite.grader_kind === 'classifier' || suite.grader_kind === 'story_choice') && (
                <Button
                  variant='outline'
                  type='button'
                  onClick={() =>
                    perform(async () =>
                      setReport({
                        ...report,
                        prompt: arm.prompt_version_id,
                        curve: await evals.curve(suite.id, report.run.id, arm.prompt_version_id),
                      }),
                    )
                  }
                >
                  {t('evals.thresholds')} · {armName(t, i, report.run.arms.length, arm.model)}
                </Button>
              )}
              {write &&
                global &&
                arm.is_production_equivalent &&
                report.run.status === 'completed' &&
                suite.versions.some(v => v.id === arm.prompt_version_id) && (
                  <Button
                    variant='outline'
                    type='button'
                    onClick={() =>
                      change(
                        () => evals.promote(suite.id, report.run.id, arm.prompt_version_id),
                        t('evals.promptPromoted'),
                      )
                    }
                  >
                    {t('evals.promotePrompt')}
                  </Button>
                )}
            </div>
          ))}
          {report.curve && (
            <Calibration
              curve={report.curve}
              apply={
                global && write && suite.can_calibrate && report.prompt === suite.prompt_id
                  ? candidate =>
                      change(
                        () => evals.apply(suite.id, report.run.id, report.prompt!, candidate),
                        t('evals.thresholdApplied'),
                      )
                  : undefined
              }
            />
          )}
        </>
      )}
    </Card>
  )
}
