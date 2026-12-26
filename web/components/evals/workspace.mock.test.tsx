import { get, post, patch, remove } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import AdminEvalsPage from '@/app/admin/evals/page'
import { evals } from '@/lib/api/client/evals'

const { mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: async () => (k: string) =>
    k === 'evals.heading' ? 'Classifier evaluations' : k,
}))
vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: mockOnSuccess }))
vi.mock(import('@/lib/auth/require-admin'), () => ({ requireAdmin: vi.fn<VitestLooseMock>() }))

const created_at = '2026-01-01'
const page_info = { end_cursor: 'older', has_next_page: true, start_cursor: 'first' }
const versions = [{ id: 'draft', provider: 'openai', platform_eligible: true, created_at }]
const suite = {
  id: 's',
  classifier: 'news',
  created_at,
  prompt_id: 'active',
  active_provider: 'openai',
  versions_next_cursor: null,
  active_platform_eligible: true,
  versions,
  precision_floor: 0.29,
  has_cases: true,
  grader_kind: 'classifier',
  can_calibrate: true,
}
const flags = { keys: [], administrator: true, enabled: true, slot: true, can_write: true }
const workspace = { page_info, results: [suite], ...flags }
const arms = ['active', 'draft'].map(id => ({
  prompt_version_id: id,
  model: id,
  is_production_equivalent: true,
}))
const credible95 = { low: 0.1, high: 1 }
const rate = { passes: 1, attempts: 1, rate: 1, credible95 }
const point = { threshold: 0.8, precision: 1, recall: 1, correct: 1, predicted: 1, relevant: 1 }
const root = '/api/v1/evals'
const measurement = { rate: 1, confidence95: credible95 }
const scoreCase = { id: 'c', priority: 'high', verdict: 'met', passes: 1, attempts: 1, measurement }
const score = {
  pilot: false,
  verdict: 'met',
  targets: [{ priority: 'high', met: 1, total: 1 }],
  gap: { cases: 1, difference: 0, credible95 },
  arms: arms.map(({ prompt_version_id: p }) => ({
    promptVersionId: p,
    rates: { plain: rate, weighted: rate },
    cases: [scoreCase],
  })),
}
const input_snapshot = { title: 'Sample', body: 'News' }
const caseItem = {
  id: 'c',
  input_snapshot,
  priority: 'high',
  required: true,
  expected_labels: ['a'],
}
const runItem = { id: 'r', created_at, status: 'completed', attempts_per_arm: 3, arms }
const runDetail = {
  failures: [],
  labels: { c: 'Sample' },
  versions: { active: created_at, draft: created_at },
  score,
}
const thresholds = {
  lower: [point],
  upper: [point],
  precisionFloor: 0.9,
  suggestion: { lower: 0.2, upper: 0.8 },
}
const responses: Record<string, unknown> = {
  [root]: workspace,
  [`${root}/s/cases`]: { page_info, results: [caseItem] },
  [`${root}/s/runs`]: { page_info, results: [runItem] },
  [`${root}/s/runs/r`]: runDetail,
  [`${root}/s/runs/r/active/thresholds`]: thresholds,
}
const match = (value: Record<string, unknown>) => expect.objectContaining(value)
const dialog = () => screen.queryByRole('dialog')
const alert = () => screen.queryByRole('alertdialog')
const button = (name: RegExp | string) => screen.queryByRole('button', { name })
async function ready(el: HTMLElement) {
  await waitFor(() => expect(el).toBeEnabled())
  return el
}
async function click(name: RegExp) {
  fireEvent.click(await ready(await screen.findByRole('button', { name })))
}
async function fill(name: RegExp, value: string) {
  fireEvent.change(await ready(await screen.findByLabelText(name)), { target: { value } })
}
async function tab(name: string) {
  fireEvent.mouseDown(await ready(await screen.findByRole('tab', { name })), { button: 0 })
}
async function action(name: string) {
  fireEvent.keyDown(await ready(await screen.findByRole('button', { name: 'Case actions' })), {
    key: 'Enter',
  })
  fireEvent.click(await screen.findByRole('menuitem', { name }))
}
async function open() {
  get.mockImplementation(async (path: string) => responses[path])
  post.mockResolvedValue({ id: 's' })
  render(await AdminEvalsPage())
  expect(screen.getByRole('cell', { name: '29%' })).toBeVisible()
  await click(/^news/)
  await screen.findByRole('tab', { name: 'Cases' })
}
describe('admin evaluations', () => {
  beforeEach(() => {
    for (const mock of [get, post, patch, remove, mockOnError, mockOnSuccess]) mock.mockReset()
  })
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
    await click(/^autotagger-agent/)
    await tab('Runs')
    expect(await screen.findByRole('button', { name: 'Start full run' })).toBeEnabled()
    expect(screen.queryByLabelText(/Classifier question/)).toBeNull()
    expect(screen.queryByLabelText(/Minimum precision/)).toBeNull()
    await click(/Full run · Completed/)
    await screen.findByRole('heading', { name: /Full run ·/ })
    expect(button(/Thresholds/)).toBeNull()
  })
  it('edits examples and resets expected answers only after saving', async () => {
    await open()
    await click(/^Add case$/)
    await fill(/Source ID/, 'post')
    await fill(/Classifier question/, 'Topic?')
    fireEvent.click(await screen.findByLabelText(/^Expected match$/))
    await click(/^Add case$/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/cases`, match({ expectedLabels: ['a'] }))
      expect(dialog()).toBeNull()
    })
    await click(/^Add case$/)
    expect(await screen.findByLabelText(/^Expected match$/)).not.toBeChecked()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(dialog()).toBeNull())
    await action('Edit priority')
    await click(/Save priority/)
    await waitFor(() => {
      expect(patch).toHaveBeenCalledWith(`${root}/s/cases/c`, { priority: 'high', required: true })
      expect(dialog()).toBeNull()
    })
    await tab('Settings')
    await click(/Save minimum/)
    await waitFor(() => expect(patch).toHaveBeenCalledWith(`${root}/s`, { floor: 0.29 }))
    await tab('Cases')
    await action('Run pilot')
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(`${root}/s/runs`, match({ pilotCaseId: 'c' })),
    )
    await action('Archive case')
    await click(/Cancel/)
    await waitFor(() => expect(alert()).toBeNull())
    expect(remove).not.toHaveBeenCalled()
    await action('Archive case')
    await click(/Confirm archive/)
    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(`${root}/s/cases/c`)
      expect(alert()).toBeNull()
    })
    await tab('Settings')
    await click(/Archive set/)
    await click(/Confirm archive/)
    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(`${root}/s`)
      expect(mockOnSuccess).toHaveBeenCalledWith('Set archived.')
    })
  })
  it('says global evals are off instead of listing no sets', async () => {
    get.mockImplementation(async () => ({ ...workspace, enabled: false, results: [], slot: false }))
    render(await AdminEvalsPage())
    expect(await screen.findByText('Global evals are turned off.')).toBeVisible()
    expect(screen.queryByText('evals.embedding')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Create set' })).toBeNull()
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
    await click(/Thresholds · active/)
    await fill(/Candidate ID/, 'candidate')
    await click(/Apply suggested/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/runs/r/active/thresholds`, {
        candidateId: 'candidate',
      })
      expect(button(/Apply suggested/)).toBeNull()
    })
    await click(/Full run · Completed/)
    await click(/Promote prompt/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/runs/r/draft/promote`, {})
      expect(button(/Promote prompt/)).toBeNull()
    })
    await click(/Start full run/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(`${root}/s/runs`, match({ promptVersionIds: ['active'] }))
      expect(mockOnSuccess).toHaveBeenCalledWith(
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
    const older = await ready(await screen.findByRole('button', { name }))
    act(() => older.focus())
    fireEvent.click(older)
    await waitFor(() => expect(button(name)).toBeNull())
    expect(screen.getByText('End of list')).toHaveFocus()
  })
  it('pages sets and explains failed writes', async () => {
    await open()
    await click(/All sets/)
    await click(/Older sets/)
    const newest = await ready(await screen.findByRole('button', { name: 'Newest sets' }))
    act(() => newest.focus())
    fireEvent.click(newest)
    expect(await screen.findByText('Newest sets', { selector: 'p' })).toHaveFocus()
    await fill(/Classifier slug/, 'news')
    await click(/Create set/)
    await waitFor(() => {
      expect(post).toHaveBeenCalledWith(root, match({ classifier: 'news' }))
      expect(mockOnSuccess).toHaveBeenCalledWith('Set created.')
    })
    await tab('Runs')
    const quota = expect.stringMatching(/Quota exhausted/)
    post.mockRejectedValueOnce(Object.assign(new Error(), { code: 'EVAL_QUOTA_EXHAUSTED' }))
    await click(/Start full run/)
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(Error),
        match({ fallback: quota, displayMessageByCode: match({ EVAL_QUOTA_EXHAUSTED: quota }) }),
      ),
    )
  })
  it('rejects incomplete questions and sends custom text with paired answers', async () => {
    const data = new FormData()
    expect(() => evals.add('s', data)).toThrow(/source/)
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
