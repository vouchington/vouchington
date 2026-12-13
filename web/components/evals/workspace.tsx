'use client'
import { getFormText } from '@/lib/form-data'
import { evals } from '@/lib/api/client/evals'
import type { Workspace } from '@/types/evals'
import { useEvalWorkspace } from './use-eval-workspace'
import { History } from './history'
import { AddCase, CaseRow } from './cases'
import { RunControls } from './run-controls'
export function EvalWorkspace({
  initial,
  communityId,
}: {
  initial: Workspace
  communityId?: string
}) {
  const model = useEvalWorkspace({ initial, communityId })
  const {
    workspace,
    selection,
    setSelection,
    notice,
    pending,
    cursor,
    suite,
    write,
    perform,
    open,
    reload,
    change,
  } = model
  return (
    <fieldset
      disabled={pending}
      className='min-w-0 space-y-4 text-sm [&_button]:rounded-md [&_button]:border [&_button]:px-3 [&_button]:py-2 [&_button:hover]:bg-muted [&_button:disabled]:opacity-50 [&_input]:rounded [&_input]:border [&_input]:p-2 [&_select]:rounded [&_select]:border [&_select]:p-2 [&_textarea]:rounded [&_textarea]:border [&_textarea]:p-2'
    >
      <output className='font-medium'>{pending ? 'Working…' : notice}</output>
      {write ? (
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
            <label>
              Classifier slug{' '}
              <input
                name='classifier'
                required
              />
            </label>
          )}
          <button type='submit'>Create set</button>
        </form>
      ) : (
        <p>This account has read-only access.</p>
      )}
      <div className='flex flex-wrap gap-2'>
        {workspace.results.map(row => (
          <button
            type='button'
            key={row.id}
            aria-pressed={row.id === suite?.id}
            className='aria-pressed:bg-muted'
            onClick={() => perform(() => open(row))}
          >
            {row.classifier} · {row.id.slice(-8)}
          </button>
        ))}
        {!workspace.results.length && <p>No evaluation sets yet.</p>}
        {cursor && (
          <button
            type='button'
            onClick={() => perform(() => reload())}
          >
            Newest sets
          </button>
        )}
        {workspace.next_cursor && (
          <button
            type='button'
            onClick={() => perform(() => reload(undefined, workspace.next_cursor ?? undefined))}
          >
            Older sets
          </button>
        )}
      </div>
      {suite && selection && (
        <>
          <h2 className='text-lg font-semibold'>
            {suite.classifier} · {suite.id.slice(-8)}
          </h2>
          {write && (
            <form
              className='flex flex-wrap items-center gap-2'
              key={suite.id}
              action={data =>
                change(() => evals.floor(suite.id, Number(data.get('floor'))), 'Precision updated.')
              }
            >
              <label>
                Minimum precision{' '}
                <input
                  name='floor'
                  type='number'
                  min='0'
                  max='1'
                  step='0.0001'
                  defaultValue={suite.precision_floor}
                  required
                />
              </label>
              <button type='submit'>Save minimum</button>
              <button
                type='button'
                onClick={() => change(() => evals.archive(suite.id), 'Set archived.')}
              >
                Archive set
              </button>
            </form>
          )}
          {write && (
            <RunControls
              workspace={workspace}
              suite={suite}
              community={!!communityId}
              change={change}
            />
          )}
          {write && workspace.slot && (workspace.administrator || suite.prompt_id) && (
            <AddCase
              key={`add-${suite.id}`}
              pilot={!workspace.administrator}
              add={data =>
                change(
                  () => evals.add(suite.id, data),
                  workspace.administrator ? 'Case added.' : 'Case added and pilot queued.',
                )
              }
            />
          )}
          <h3 className='font-semibold'>Cases</h3>
          {selection.examples.results.map(example => (
            <CaseRow
              key={example.id}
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
                write && workspace.administrator && suite.prompt_id
                  ? () =>
                      change(
                        () => evals.start(suite.id, [suite.prompt_id!], example.id),
                        'Pilot queued.',
                      )
                  : undefined
              }
            />
          ))}
          {selection.examples.next_cursor && (
            <button
              type='button'
              onClick={() =>
                perform(async () =>
                  setSelection({
                    ...selection,
                    examples: await evals.cases(
                      suite.id,
                      selection.examples.next_cursor ?? undefined,
                    ),
                  }),
                )
              }
            >
              Older cases
            </button>
          )}
          <History model={model} />
        </>
      )}
    </fieldset>
  )
}
