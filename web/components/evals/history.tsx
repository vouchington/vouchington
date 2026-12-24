import { codeLabel } from '@/lib/i18n/code-label'
import {
  EVAL_RUN_STATUS_LABEL_KEYS,
  EVAL_VERDICT_LABEL_KEYS,
} from '@/lib/i18n/code-labels/eval-run'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { TimeAgo } from '@/components/shared/time-ago'
import { Status } from './display'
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
        <h3 className='font-semibold'>{t('evals.runHistory')}</h3>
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
        <Table scrollLabel={t('evals.runHistory')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('evals.run')}</TableHead>
              <TableHead>{t('evals.status')}</TableHead>
              <TableHead>{t('evals.model')}</TableHead>
              <TableHead>{t('evals.verdict')}</TableHead>
              <TableHead>{t('evals.started')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {selection.history.results.map(run => (
              <TableRow
                key={run.id}
                className={report?.run.id === run.id ? 'bg-muted' : ''}
              >
                <TableCell>
                  <Button
                    type='button'
                    variant='link'
                    className='p-0 text-foreground'
                    aria-label={`${run.attempts_per_arm === 1 ? t('evals.pilot') : t('evals.fullRun')} · ${codeLabel(EVAL_RUN_STATUS_LABEL_KEYS, run.status, t)}`}
                    onClick={() =>
                      perform(async () =>
                        setReport({ run, detail: await evals.detail(suite.id, run.id) }),
                      )
                    }
                  >
                    {run.attempts_per_arm === 1 ? t('evals.pilot') : t('evals.fullRun')}
                  </Button>
                </TableCell>
                <TableCell>
                  <Status value={run.status} />
                </TableCell>
                <TableCell>
                  {run.arms.map(arm => arm.model).join(' / ')}
                  {run.judge_model && (
                    <p>
                      {t('evals.judge')} · {run.judge_model}
                    </p>
                  )}
                </TableCell>
                <TableCell>{codeLabel(EVAL_VERDICT_LABEL_KEYS, run.verdict, t)}</TableCell>
                <TableCell>
                  <TimeAgo date={run.created_at} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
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
      {report && (
        <>
          <Results
            run={report.run}
            detail={report.detail}
          />
          {report.run.arms.map((arm, i) => (
            <div key={arm.prompt_version_id}>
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
                  {t('evals.thresholds')} · {arm.model} · {t('evals.arm', { number: i + 1 })}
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
