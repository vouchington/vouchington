import { useTranslations } from '@/lib/i18n/use-translations'
import { Card } from '@/components/ui/card'
import { ListContinuation } from '@/components/shared/list-continuation'
import { Button } from '@/components/ui/button'
import { evals } from '@/lib/api/client/evals'
import type { Model } from './use-eval-workspace'
import { Table, TableHeader, TableBody, TableRow, TableHead } from '@/components/ui/table'
import { AddCase } from './cases'
import { CaseRow } from './case-row'
export function CaseTable({ model }: { model: Model }) {
  const t = useTranslations()
  const { workspace, communityId, write, perform, selection, suite, change } = model
  if (!suite || !selection) return null
  return (
    <Card className='overflow-hidden'>
      <div className='flex items-center justify-between gap-3 p-4'>
        <h3 className='font-semibold'>
          {t('evals.cases')} · {suite.case_count}
          {suite.skipped_case_count > 0 &&
            ` · ${t('evals.casesNotRunning', { count: suite.skipped_case_count })}`}
        </h3>
        {write &&
          (workspace.administrator || suite.grader_kind === 'classifier') &&
          workspace.slot &&
          (workspace.administrator || model.promptId) && (
            <fieldset
              disabled={!workspace.administrator && !model.platformEligible}
              hidden={!workspace.administrator && !model.platformEligible}
            >
              <AddCase
                grader={suite.grader_kind}
                key={`add-${suite.id}`}
                pilot={!workspace.administrator}
                pending={model.pending}
                add={model.addCase}
              />
            </fieldset>
          )}
      </div>
      {!selection.examples.results.length ? (
        <p className='px-4 pb-6 text-muted-foreground'>{t('evals.noCasesYet')}</p>
      ) : (
        <Table scrollLabel={t('evals.cases')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('evals.example')}</TableHead>
              <TableHead>{t('evals.priority')}</TableHead>
              <TableHead>{t('evals.expectedLabels')}</TableHead>
              {write && <TableHead>{t('evals.actions')}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {selection.examples.results.map(example => (
              <CaseRow
                grader={suite.grader_kind}
                key={`${example.id}-${example.priority}-${example.required}`}
                example={example}
                edit={
                  write
                    ? (data, saved) =>
                        change(async () => {
                          await evals.edit(suite.id, example.id, data)
                          saved()
                        }, t('evals.prioritySaved'))
                    : undefined
                }
                pending={model.pending}
                remove={
                  write
                    ? () =>
                        change(() => evals.remove(suite.id, example.id), t('evals.caseArchived'))
                    : undefined
                }
                pilot={
                  write &&
                  !example.skip_reason &&
                  workspace.slot &&
                  model.platformEligible &&
                  model.promptId &&
                  (!communityId || example.pilot_available)
                    ? () =>
                        change(
                          () => evals.start(suite.id, [model.promptId!], example.id),
                          t('evals.pilotQueued'),
                        )
                    : undefined
                }
              />
            ))}
          </TableBody>
        </Table>
      )}
      <ListContinuation isShown={Boolean(selection.examples.page_info.end_cursor)}>
        <Button
          variant='outline'
          type='button'
          onClick={() =>
            perform(async () =>
              model.setSelection({
                ...selection,
                examples: await evals.cases(
                  suite.id,
                  selection.examples.page_info.end_cursor ?? undefined,
                ),
              }),
            )
          }
        >
          {t('evals.olderCases')}
        </Button>
      </ListContinuation>
    </Card>
  )
}
