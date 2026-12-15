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
  choose,
  change,
}: {
  workspace: Workspace
  suite: Suite
  community: boolean
  prompt?: string
  platformEligible: boolean
  choose: (value: { suite: string; id: string }) => void
  change: (task: () => Promise<unknown>, message: string) => void
}) {
  const { prompt_id: active } = suite
  const blocked = !workspace.slot
    ? 'No active classifier slot.'
    : workspace.quota
      ? 'Community run quota exhausted.'
      : null
  return (
    <div className='space-y-3'>
      {blocked && <p>{blocked}</p>}
      {!active && <p>No active prompt for this classifier.</p>}
      {!suite.has_cases && suite.grader_kind === 'classifier' && <p>Add a case to start a run.</p>}
      {prompt && (
        <Label>
          Prompt{' '}
          <NativeSelect
            name='prompt'
            value={prompt}
            onChange={event => choose({ suite: suite.id, id: event.target.value })}
          >
            {active && <option value={active}>Active</option>}
            {suite.versions.map(v => (
              <option
                key={v.id}
                value={v.id}
              >
                {community ? 'Version' : 'Draft'} · {new Date(v.created_at).toISOString()}
              </option>
            ))}
          </NativeSelect>
        </Label>
      )}
      {prompt && !platformEligible && (
        <p>
          Platform runs and pilots are unavailable for this version. Use a personal OpenRouter key
          to run Jev.
        </p>
      )}
      {!blocked && platformEligible && suite.has_cases && prompt && (
        <form
          className='flex flex-wrap items-center gap-2'
          action={data => {
            change(() => {
              if (data.has('compare') && active === prompt)
                throw new EvalValidationError(
                  'Choose a draft to compare against the active prompt.',
                )
              return evals.start(
                suite.id,
                data.has('compare') && active && active !== prompt ? [prompt, active] : [prompt],
              )
            }, 'Run queued. Refresh results to check for completion.')
          }}
        >
          {!community && active && suite.active_platform_eligible && suite.versions.length > 0 && (
            <Label>
              <Input
                type='checkbox'
                name='compare'
              />{' '}
              Compare a draft against the active prompt
            </Label>
          )}
          <Button type='submit'>Start full run</Button>
        </form>
      )}
      {community &&
        (!workspace.keys.length ? (
          <p>No personal key saved. Add a provider key to run without using community quota.</p>
        ) : !suite.personal_allowed ? (
          <p>Personal keys require public posts or custom text.</p>
        ) : (
          prompt &&
          suite.has_cases &&
          workspace.keys.map(k => (
            <Button
              type='button'
              key={k.id}
              onClick={() =>
                change(
                  () => evals.start(suite.id, [prompt], undefined, k.id),
                  'Personal run queued.',
                )
              }
            >
              Run with {k.provider} · {k.last_four}
            </Button>
          ))
        ))}
    </div>
  )
}
