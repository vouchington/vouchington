'use client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Personal } from './personal'
import { getFormText } from '@/lib/form-data'
import { evals } from '@/lib/api/client/evals'
import type { Workspace } from '@/types/evals'
import { useEvalWorkspace } from './use-eval-workspace'
import { History } from './history'
import { AddCase, CaseRow } from './cases'
import { RunControls } from './run-controls'
type Props = { initial: Workspace; communityId?: string }
export function EvalWorkspace({ initial, communityId }: Props) {
  const model = useEvalWorkspace({ initial, communityId })
  const { workspace, selection, cursor, suite, write, perform, open, reload, change } = model
  return (
    <fieldset
      disabled={model.pending}
      className='space-y-4'
    >
      <output className='font-medium'>{model.pending ? 'Working…' : ''}</output>
      {communityId && workspace.enabled && <Personal model={model} />}
      {write && workspace.slot ? (
        <form
          className='flex flex-wrap items-center gap-3'
          action={data =>
            perform(async () => {
              const created = await evals.create(
                getFormText(data, 'classifier')?.trim() ?? 'community-moderation',
                communityId,
              )
              await reload(created.id)
            }, 'Set created.')
          }
        >
          {!communityId && (
            <Label>
              Classifier slug{' '}
              <Input
                name='classifier'
                required
              />
            </Label>
          )}
          <Button type='submit'>Create set</Button>
        </form>
      ) : (
        !write && <p>This account has read-only access.</p>
      )}
      <div className='flex flex-wrap gap-2'>
        {workspace.results.map(row => (
          <Button
            type='button'
            key={row.id}
            aria-pressed={row.id === suite?.id}
            className='aria-pressed:bg-muted'
            onClick={() => perform(() => open(row))}
          >
            {row.classifier} · {row.created_at}
          </Button>
        ))}
        {!workspace.results.length && <p>{model.emptyMessage}</p>}
        {cursor && (
          <Button
            type='button'
            onClick={() => perform(() => reload())}
          >
            Newest sets
          </Button>
        )}
        {workspace.page_info.end_cursor && (
          <Button
            type='button'
            onClick={() =>
              perform(() => reload(undefined, workspace.page_info.end_cursor ?? undefined))
            }
          >
            Older sets
          </Button>
        )}
      </div>
      {suite && selection && (
        <>
          <h2 className='text-lg font-semibold'>
            {suite.classifier} · {suite.created_at}
          </h2>
          {write && (
            <form
              className='flex flex-wrap items-center gap-2'
              key={`${suite.id}-${suite.precision_floor}`}
              action={data =>
                change(() => evals.floor(suite.id, Number(data.get('floor'))), 'Precision updated.')
              }
            >
              {suite.grader_kind === 'classifier' && (
                <>
                  <Label>
                    Minimum precision{' '}
                    <Input
                      name='floor'
                      type='number'
                      min='0'
                      max='1'
                      step='0.0001'
                      defaultValue={suite.precision_floor}
                      required
                    />
                  </Label>
                  <Button type='submit'>Save minimum</Button>
                </>
              )}
              <Button
                type='button'
                onClick={() => change(() => evals.archive(suite.id), 'Set archived.')}
              >
                Archive set
              </Button>
            </form>
          )}
          {write && (
            <RunControls
              workspace={workspace}
              suite={suite}
              community={!!communityId}
              prompt={model.promptId}
              platformEligible={model.platformEligible}
              model={model}
              change={change}
            />
          )}
          {write &&
            suite.grader_kind === 'classifier' &&
            workspace.slot &&
            (workspace.administrator || model.promptId) && (
              <fieldset
                disabled={!workspace.administrator && !model.platformEligible}
                hidden={!workspace.administrator && !model.platformEligible}
              >
                <AddCase
                  key={`add-${suite.id}`}
                  pilot={!workspace.administrator}
                  add={model.addCase}
                />
              </fieldset>
            )}
          <h3 className='font-semibold'>Cases</h3>
          {selection.examples.results.map(example => (
            <CaseRow
              key={`${example.id}-${example.priority}-${example.required}`}
              example={example}
              edit={
                write
                  ? data => change(() => evals.edit(suite.id, example.id, data), 'Priority saved.')
                  : undefined
              }
              remove={
                write
                  ? () => change(() => evals.remove(suite.id, example.id), 'Case archived.')
                  : undefined
              }
              pilot={
                write &&
                workspace.slot &&
                model.platformEligible &&
                model.promptId &&
                (!communityId || example.pilot_available)
                  ? () =>
                      change(
                        () => evals.start(suite.id, [model.promptId!], example.id),
                        'Pilot queued.',
                      )
                  : undefined
              }
            />
          ))}
          {selection.examples.page_info.end_cursor && (
            <Button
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
              Older cases
            </Button>
          )}
          <History model={model} />
        </>
      )}
    </fieldset>
  )
}
