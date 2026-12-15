'use client'
import { useState, useTransition } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import { evals, EvalValidationError } from '@/lib/api/client/evals'
import type { Workspace, Suite, Example, Page, HistoryItem, Detail, Curve } from '@/types/evals'

function reportEvalError(err: unknown) {
  const code = err instanceof Error && 'code' in err ? err.code : null
  if (code === 'EVAL_QUOTA_EXHAUSTED') {
    const message = 'Quota exhausted. Use a personal key for public posts or custom text.'
    onError(err, { fallback: message, displayMessageByCode: { EVAL_QUOTA_EXHAUSTED: message } })
    return
  }
  if (code === 'EVAL_SLOT_REQUIRED') {
    const message = 'An active classifier slot is required.'
    onError(err, { fallback: message, displayMessageByCode: { EVAL_SLOT_REQUIRED: message } })
    return
  }
  if (err instanceof EvalValidationError) {
    onError(err, { fallback: err.message, skipSentry: true })
    return
  }
  onError(err, { fallback: 'Unable to complete this request. Try again.' })
}

type Selection = { suite: Suite; examples: Page<Example>; history: Page<HistoryItem> }
type Report = { run: HistoryItem; detail: Detail; curve?: Curve; prompt?: string }
export function useEvalWorkspace({
  initial,
  communityId,
}: {
  initial: Workspace
  communityId?: string
}) {
  const [workspace, setWorkspace] = useState(initial)
  const [selection, setSelection] = useState<Selection>()
  const [report, setReport] = useState<Report>()
  const [pending, start] = useTransition()
  const [cursor, setCursor] = useState<string>()
  const suite = selection?.suite
  const [chosen, setChosen] = useState<{ suite: string; id: string; before?: string }>()
  function choose(id: string) {
    if (!suite) return
    const index = suite.versions.findIndex(v => v.id === id)
    setChosen({ suite: suite.id, id, before: suite.versions[index - 1]?.id })
  }
  const promptId =
    suite &&
    chosen?.suite === suite.id &&
    (chosen.id === suite.prompt_id || suite.versions.some(v => v.id === chosen.id))
      ? chosen.id
      : (suite?.prompt_id ?? suite?.versions[0]?.id)
  const platformEligible =
    promptId === suite?.prompt_id
      ? suite?.active_platform_eligible
      : suite?.versions.find(v => v.id === promptId)?.platform_eligible
  const write = workspace.can_write
  const global = workspace.administrator && !communityId

  function perform(task: () => Promise<unknown>, success = '') {
    start(async () => {
      try {
        const outcome = await task()
        if (success && outcome !== false) onSuccess(success)
      } catch (err) {
        reportEvalError(err)
      }
    })
  }
  async function open(fresh: Suite) {
    let item = fresh
    // Revalidate the selected older version without replaying every intermediate page.
    const selected = chosen?.suite === item.id ? chosen.id : undefined
    const predecessor = chosen?.before
    if (
      selected &&
      predecessor &&
      item.versions_next_cursor &&
      item.prompt_id !== selected &&
      !item.versions.some(v => v.id === selected)
    ) {
      const page = await evals.versions(item.id, predecessor, communityId)
      const pinned = page.results
        .find(row => row.id === item.id)
        ?.versions.find(v => v.id === selected)
      if (pinned) item = { ...item, versions: [...item.versions, pinned] }
    }
    const [examples, history] = await Promise.all([evals.cases(item.id), evals.history(item.id)])
    setSelection({ suite: item, examples, history })
    setReport(undefined)
  }
  async function reload(id?: string, before?: string) {
    const fresh = await evals.sets(communityId, before)
    setWorkspace(fresh)
    setCursor(before)
    const item = fresh.results.find(row => row.id === id)
    if (item) await open(item)
    else {
      setSelection(undefined)
      setReport(undefined)
    }
  }
  function handleMoreVersions() {
    if (!suite?.versions_next_cursor) return
    const before = suite.versions_next_cursor
    perform(async () => {
      const page = await evals.versions(suite.id, before, communityId)
      const next = page.results.find(row => row.id === suite.id)
      if (!next) throw new EvalValidationError('Evaluation set unavailable.')
      setSelection(current =>
        current?.suite.id === suite.id && current.suite.versions_next_cursor === before
          ? {
              ...current,
              suite: {
                ...current.suite,
                versions: [
                  ...current.suite.versions.filter(v => v.id >= before),
                  ...next.versions,
                  ...current.suite.versions.filter(
                    v => next.versions_next_cursor && v.id < next.versions_next_cursor,
                  ),
                ],
                versions_next_cursor: next.versions_next_cursor,
              },
            }
          : current,
      )
    })
  }
  function change(task: () => Promise<unknown>, message: string) {
    perform(async () => {
      await task()
      try {
        await reload(suite?.id, cursor)
      } catch (err) {
        onError(err, { fallback: `${message} Refresh to see the latest data.` })
        return false
      }
      return true
    }, message)
  }
  function addCase(form: HTMLFormElement) {
    if (!suite) return
    const data = new FormData(form)
    change(
      async () => {
        await evals.add(suite.id, data, communityId ? promptId : undefined)
        form.reset()
      },
      workspace.administrator ? 'Case added.' : 'Case added and pilot queued.',
    )
  }
  return {
    addCase,
    promptId,
    platformEligible: !!platformEligible,
    handleMoreVersions,
    choose,
    workspace,
    selection,
    setSelection,
    report,
    setReport,
    pending,
    cursor,
    suite,
    write,
    global,
    perform,
    open,
    reload,
    change,
    communityId,
  }
}
export type Model = ReturnType<typeof useEvalWorkspace>
