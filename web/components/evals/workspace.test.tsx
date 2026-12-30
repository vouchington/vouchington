import {
  resetWorkspaceMocks,
  notifications,
  suite,
  root,
  workspace,
  responses,
  page_info,
  match,
  queries,
  click,
  fill,
  tab,
  action,
  open,
} from '@/test-helpers/components/evals-workspace.mock-support'
import { get, post, patch, remove } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AdminEvalsPage from '@/app/admin/evals/page'
import { evals } from '@/lib/api/client/evals'
describe('admin evaluations', () => {
  beforeEach(resetWorkspaceMocks)
  it('runs topic cases without offering classifier inputs or thresholds', async () => {
    const topic = {
      ...suite,
      classifier: 'autotagger-agent',
      grader_kind: 'topics',
      can_calibrate: false,
    }
    get.mockImplementation(async (path: string) =>
      path === root ? { ...workspace, results: [topic] } : responses[path],
    )
    render(await AdminEvalsPage())
    await click(/^Autotagger/)
    await tab('Runs')
    expect(await screen.findByRole('button', { name: 'Start full run' })).toBeEnabled()
    expect(screen.queryByLabelText(/Classifier question/)).toBeNull()
    expect(screen.queryByLabelText(/Minimum precision/)).toBeNull()
    await click(/Full run · Completed/)
    await screen.findByRole('heading', { name: 'Every case met its target' })
    expect(queries.button(/Thresholds/)).toBeNull()
  })
  it('edits examples and resets expected answers only after saving', async () => {
    await open()
    await click(/^Add case$/)
    await fill(/Post ID/, 'post')
    await fill(/Classifier question/, 'Topic?')
    fireEvent.click(await screen.findByLabelText(/^Expected match$/))
    await click(/^Add case$/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/cases`, match({ expectedLabels: ['a'] }))
      expect(queries.dialog()).toBeNull()
    })
    await click(/^Add case$/)
    expect(await screen.findByLabelText(/^Expected match$/)).not.toBeChecked()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(queries.dialog()).toBeNull())
    await action('Edit priority')
    await click(/Save priority/)
    await waitFor(() => {
      expect(patch).toHaveBeenCalledWith(`${root}/s/cases/c`, { priority: 'high', required: true })
      expect(queries.dialog()).toBeNull()
    })
    await tab('Settings')
    await click(/Save minimum/)
    await waitFor(() => expect(patch).toHaveBeenCalledWith(`${root}/s`, { floor: 0.29 }))
    await tab('Cases')
    await click('Run pilot')
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(`${root}/s/runs`, match({ pilotCaseId: 'c' })),
    )
    // Starting a run shows where its result will appear.
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Runs' })).toHaveAttribute('aria-selected', 'true'),
    )
    // A closing dialog returns focus to the Cases tab, which must not switch the view back.
    fireEvent.focus(screen.getByRole('tab', { name: 'Cases' }))
    expect(screen.getByRole('tab', { name: 'Runs' })).toHaveAttribute('aria-selected', 'true')
    await tab('Cases')
    await action('Archive case')
    await click(/Cancel/)
    await waitFor(() => expect(queries.alert()).toBeNull())
    expect(remove).not.toHaveBeenCalled()
    await action('Archive case')
    await click(/Confirm archive/)
    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(`${root}/s/cases/c`)
      expect(queries.alert()).toBeNull()
    })
    await tab('Settings')
    await click(/Archive set/)
    await click(/Confirm archive/)
    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(`${root}/s`)
      expect(notifications.mockOnSuccess).toHaveBeenCalledWith('Set archived.')
    })
  })
  it('says global evals are off instead of listing no sets', async () => {
    get.mockImplementation(async () => ({ ...workspace, enabled: false, results: [], slot: false }))
    render(await AdminEvalsPage())
    expect(await screen.findByText('Global evals are turned off.')).toBeVisible()
    expect(screen.queryByText('evals.embedding')).toBeNull()
    expect(screen.queryByRole('button', { name: 'New set' })).toBeNull()
    expect(screen.queryByText('No evaluation sets yet.')).toBeNull()
  })
  it('compares drafts and calibrates only the active arm', async () => {
    const before = { searchParams: { before: 'older' } }
    await open()
    await tab('Runs')
    await click(/Refresh results/)
    await click(/Older runs/)
    await waitFor(() => expect(get).toHaveBeenCalledWith(`${root}/s/runs`, before))
    await tab('Cases')
    await click(/Older cases/)
    await waitFor(() => expect(get).toHaveBeenCalledWith(`${root}/s/cases`, before))
    await tab('Runs')
    await click(/Full run · Completed/)
    await click('Thresholds · Tested prompt · active')
    await fill(/Candidate ID/, 'candidate')
    await click(/Apply suggested/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/runs/r/active/thresholds`, {
        candidateId: 'candidate',
      })
      expect(queries.button(/Apply suggested/)).toBeNull()
    })
    await click(/Full run · Completed/)
    await click(/Promote prompt/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/runs/r/draft/promote`, {})
      expect(queries.button(/Promote prompt/)).toBeNull()
    })
    await click(/Start full run/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/runs`, match({ promptVersionIds: ['active'] }))
      expect(notifications.mockOnSuccess).toHaveBeenCalledWith(
        'Run queued. Refresh results to check for completion.',
      )
    })
  })
  it.each([
    ['Older cases', () => tab('Cases')],
    ['Older runs', () => tab('Runs')],
    ['Older sets', () => click(/All sets/)],
  ])('keeps the focus in the list when "%s" reaches the last page', async (name, show) => {
    await open()
    get.mockImplementation(
      async (path: string, options?: { searchParams?: { before?: string } }) =>
        options?.searchParams?.before
          ? { ...(responses[path] as object), page_info: { ...page_info, end_cursor: null } }
          : responses[path],
    )
    await show()
    await click(name, { focus: true })
    await waitFor(() => expect(queries.button(name)).toBeNull())
    expect(screen.getByText('End of list')).toHaveFocus()
  })
  it('pages sets and explains failed writes', async () => {
    await open()
    await click(/All sets/)
    await click(/Older sets/)
    await click('Newest sets', { focus: true })
    expect(await screen.findByText('Newest sets', { selector: 'p' })).toHaveFocus()
    await click('New set')
    fireEvent.click(await screen.findByRole('radio', { name: /^Topic tagging/ }))
    await click('Create set')
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(root, { classifier: 'tagging' })
      expect(notifications.mockOnSuccess).toHaveBeenCalledWith('Set created.')
    })
    await tab('Runs')
    const quota = expect.stringMatching(/Quota exhausted/)
    post.mockRejectedValueOnce(Object.assign(new Error(), { code: 'EVAL_QUOTA_EXHAUSTED' }))
    await click(/Start full run/)
    await waitFor(() =>
      expect(notifications.mockOnError).toHaveBeenCalledWith(
        expect.any(Error),
        match({ fallback: quota, displayMessageByCode: match({ EVAL_QUOTA_EXHAUSTED: quota }) }),
      ),
    )
  })
  it('rejects incomplete questions and sends custom text with paired answers', async () => {
    const data = new FormData()
    expect(() => evals.add('s', data)).toThrow(/case input/)
    data.set('kind', 'custom')
    data.set('source', 'Story')
    data.set('rules', 'Sports?')
    data.set('match1', 'on')
    expect(() => evals.add('s', data)).toThrow(/second question/)
    data.set('second', 'News?')
    await evals.add('s', data)
    expect(post).toHaveBeenCalledWith(
      `${root}/s/cases`,
      match({ expectedLabels: ['b'], source: { kind: 'custom', body: 'Story', title: '' } }),
    )
    data.set('key0', 'topic:1')
    data.set('match0', 'on')
    await evals.add('s', data)
    expect(post).toHaveBeenLastCalledWith(
      `${root}/s/cases`,
      match({
        expectedLabels: ['topic:1', 'b'],
        candidates: expect.arrayContaining([match({ key: 'topic:1', body: 'Sports?' })]),
      }),
    )
  })
})
