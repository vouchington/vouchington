import { Button } from '@/components/ui/button'
import { evals } from '@/lib/api/client/evals'
import type { Model } from './use-eval-workspace'
import { Results } from './results'
import { Calibration } from './curve'
export function History({ model }: { model: Model }) {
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
    <>
      <div className='flex items-center gap-3'>
        <h3 className='font-semibold'>Run history</h3>
        <Button
          type='button'
          onClick={() => perform(() => reload(suite.id, cursor))}
        >
          Refresh results
        </Button>
      </div>
      {selection.history.results.map(run => (
        <Button
          key={run.id}
          type='button'
          onClick={() =>
            perform(async () => setReport({ run, detail: await evals.detail(suite.id, run.id) }))
          }
        >
          {run.attempts_per_arm === 1 ? 'Pilot' : 'Full run'} · {run.status} · {run.created_at}
        </Button>
      ))}
      {selection.history.page_info.end_cursor && (
        <Button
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
          Older runs
        </Button>
      )}
      {report && (
        <>
          <Results
            run={report.run}
            detail={report.detail}
          />
          {report.run.arms.map((arm, i) => (
            <div key={arm.prompt_version_id}>
              {suite.grader_kind === 'classifier' && (
                <Button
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
                  Thresholds · {arm.model} · Arm {i + 1}
                </Button>
              )}
              {write &&
                global &&
                arm.is_production_equivalent &&
                report.run.status === 'completed' &&
                suite.versions.some(v => v.id === arm.prompt_version_id) && (
                  <Button
                    type='button'
                    onClick={() =>
                      change(
                        () => evals.promote(suite.id, report.run.id, arm.prompt_version_id),
                        'Prompt promoted.',
                      )
                    }
                  >
                    Promote prompt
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
                        'Threshold applied.',
                      )
                  : undefined
              }
            />
          )}
        </>
      )}
    </>
  )
}
