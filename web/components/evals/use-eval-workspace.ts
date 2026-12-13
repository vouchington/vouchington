'use client'
import { useState, useTransition } from 'react'
import { evals } from '@/lib/api/client/evals'
import type { Workspace, Suite, Example, Page, HistoryItem, Detail, Curve } from '@/types/evals'

function feedback(error: unknown) {
  const code = error instanceof Error && 'code' in error ? error.code : null
  if (code === 'EVAL_QUOTA_EXHAUSTED')
    return 'Quota exhausted. Use a personal key for public posts or custom text.'
  if (code === 'EVAL_SLOT_REQUIRED') return 'An active classifier slot is required.'
  return error instanceof Error ? error.message : 'Unable to complete this request. Try again.'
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
  const [notice, setNotice] = useState('')
  const [pending, start] = useTransition()
  const [cursor, setCursor] = useState<string>()
  const suite = selection?.suite
  const write = workspace.can_write
  const global = workspace.administrator && !communityId

  function perform(task: () => Promise<unknown>, success = '') {
    setNotice('')
    start(async () => {
      try {
        await task()
        setNotice(success)
      } catch (err) {
        setNotice(feedback(err))
      }
    })
  }
  async function open(item: Suite) {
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
  function change(task: () => Promise<unknown>, message: string) {
    perform(async () => {
      await task()
      try {
        await reload(suite?.id, cursor)
      } catch {
        setNotice('')
        throw new Error(`${message} Refresh to see the latest data.`)
      }
    }, message)
  }
  function addCase(form: HTMLFormElement) {
    if (!suite) return
    const data = new FormData(form)
    change(
      async () => {
        await evals.add(suite.id, data)
        form.reset()
      },
      workspace.administrator ? 'Case added.' : 'Case added and pilot queued.',
    )
  }
  return {
    addCase,
    workspace,
    selection,
    setSelection,
    report,
    setReport,
    notice,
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
