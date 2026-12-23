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
  getTranslations: async () => (key: string) =>
    key === 'evals.heading' ? 'Classifier evaluations' : key,
}))
vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: mockOnSuccess }))
vi.mock(import('@/lib/auth/require-admin'), () => ({ requireAdmin: vi.fn<VitestLooseMock>() }))

const created_at = '2026-01-01'
const page_info = { end_cursor: 'older', has_next_page: true, start_cursor: 'first' }
const workspace = {
  page_info,
  results: [
    {
      id: 's',
      classifier: 'news',
      created_at,
      prompt_id: 'active',
      active_provider: 'openai',
      versions_next_cursor: null,
      active_platform_eligible: true,
      versions: [{ id: 'draft', provider: 'openai', platform_eligible: true, created_at }],
      precision_floor: 0.29,
      has_cases: true,
      grader_kind: 'classifier',
      can_calibrate: true,
    },
  ],
  keys: [],
  administrator: true,
  enabled: true,
  slot: true,
  can_write: true,
}
const arms = ['active', 'draft'].map(prompt_version_id => ({
  prompt_version_id,
  model: prompt_version_id,
  is_production_equivalent: true,
}))
const credible95 = { low: 0.1, high: 1 }
const rate = { passes: 1, attempts: 1, rate: 1, credible95 }
const point = { threshold: 0.8, precision: 1, recall: 1, correct: 1, predicted: 1, relevant: 1 }
const root = '/api/v1/evals'
const responses: Record<string, unknown> = {
  [root]: workspace,
  [`${root}/s/cases`]: {
    page_info,
    results: [
      {
        id: 'c',
        input_snapshot: { title: 'Sample', body: 'News' },
        priority: 'high',
        required: true,
        expected_labels: ['a'],
      },
    ],
  },
  [`${root}/s/runs`]: {
    page_info,
    results: [{ id: 'r', created_at, status: 'completed', attempts_per_arm: 3, arms }],
  },
  [`${root}/s/runs/r`]: {
    failures: [],
    labels: { c: 'Sample' },
    versions: { active: created_at, draft: created_at },
    score: {
      pilot: false,
      verdict: 'met',
      targets: [{ priority: 'high', met: 1, total: 1 }],
      gap: { cases: 1, difference: 0, credible95 },
      arms: arms.map(({ prompt_version_id }) => ({
        promptVersionId: prompt_version_id,
        rates: { plain: rate, weighted: rate },
        cases: [
          {
            id: 'c',
            priority: 'high',
            verdict: 'met',
            passes: 1,
            attempts: 1,
            measurement: { rate: 1, confidence95: credible95 },
          },
        ],
      })),
    },
  },
  [`${root}/s/runs/r/active/thresholds`]: {
    lower: [point],
    upper: [point],
    precisionFloor: 0.9,
    suggestion: { lower: 0.2, upper: 0.8 },
  },
}
async function click(name: RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }))
  await waitFor(() => expect(screen.queryByText('Working…')).toBeNull())
}
function fill(name: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } })
}
function tab(name: string) {
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 })
}
async function action(name: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Case actions' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name }))
  await waitFor(() => expect(screen.queryByText('Working…')).toBeNull())
}
async function open() {
  get.mockImplementation(async (path: string) => responses[path])
  post.mockResolvedValue({ id: 's' })
  render(await AdminEvalsPage())
  expect(screen.getByRole('cell', { name: '29%' })).toBeVisible()
  await click(/^news/)
}
describe('admin evaluations', () => {
  beforeEach(() => {
    mockOnError.mockReset()
    mockOnSuccess.mockReset()
  })
  it('runs topic cases without offering classifier inputs or thresholds', async () => {
    get.mockImplementation(async (path: string) =>
      path === root
        ? {
            ...workspace,
            results: [
              {
                ...workspace.results[0],
                classifier: 'autotagger-agent',
                grader_kind: 'topics',
                can_calibrate: false,
              },
            ],
          }
        : responses[path],
    )
    render(await AdminEvalsPage())
    await click(/^autotagger-agent/)
    tab('Runs')
    expect(screen.getByRole('button', { name: 'Start full run' })).toBeEnabled()
    expect(screen.queryByLabelText(/Classifier question/)).toBeNull()
    expect(screen.queryByLabelText(/Minimum precision/)).toBeNull()
    await click(/Full run · completed/)
    expect(screen.queryByRole('button', { name: /Thresholds/ })).toBeNull()
  })
  it('edits examples and resets expected answers only after saving', async () => {
    await open()
    await click(/^Add case$/)
    fill(/Source ID/, 'post')
    fill(/Classifier question/, 'Topic?')
    fireEvent.click(screen.getByLabelText(/^Expected match$/))
    await click(/^Add case$/)
    expect(post).toHaveBeenCalledWith(
      `${root}/s/cases`,
      expect.objectContaining({ expectedLabels: ['a'] }),
    )
    await click(/^Add case$/)
    expect(screen.getByLabelText(/^Expected match$/)).not.toBeChecked()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await action('Edit priority')
    await click(/Save priority/)
    tab('Settings')
    await click(/Save minimum/)
    expect(patch).toHaveBeenCalledWith(`${root}/s`, { floor: 0.29 })
    tab('Cases')
    await action('Run pilot')
    expect(post).toHaveBeenCalledWith(
      `${root}/s/runs`,
      expect.objectContaining({ pilotCaseId: 'c' }),
    )
    await action('Archive case')
    await click(/Cancel/)
    expect(remove).not.toHaveBeenCalled()
    await action('Archive case')
    await click(/Confirm archive/)
    tab('Settings')
    await click(/Archive set/)
    await click(/Confirm archive/)
    expect(remove).toHaveBeenCalledWith(`${root}/s/cases/c`)
    expect(remove).toHaveBeenCalledWith(`${root}/s`)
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
    await open()
    tab('Runs')
    await click(/Refresh results/)
    await click(/Older runs/)
    tab('Cases')
    await click(/Older cases/)
    tab('Runs')
    await click(/Full run · completed/)
    await click(/Thresholds · active/)
    fill(/Candidate ID/, 'candidate')
    await click(/Apply suggested/)
    expect(post).toHaveBeenCalledWith(`${root}/s/runs/r/active/thresholds`, {
      candidateId: 'candidate',
    })
    await click(/Full run · completed/)
    await click(/Promote prompt/)
    expect(post).toHaveBeenCalledWith(`${root}/s/runs/r/draft/promote`, {})
    await click(/Start full run/)
    expect(post).toHaveBeenCalledWith(
      `${root}/s/runs`,
      expect.objectContaining({ promptVersionIds: ['active'] }),
    )
  })
  it.each([
    ['Older cases', async () => tab('Cases')],
    ['Older runs', async () => tab('Runs')],
    ['Older sets', () => click(/All sets/)],
  ])('keeps the focus in the list when "%s" reaches the last page', async (name, show) => {
    await open()
    get.mockImplementation(async (path: string, options?: { searchParams?: { before?: string } }) =>
      options?.searchParams?.before
        ? { ...(responses[path] as object), page_info: { ...page_info, end_cursor: null } }
        : responses[path],
    )
    await show()
    const older = await screen.findByRole('button', { name })
    act(() => older.focus())
    fireEvent.click(older)
    await waitFor(() => expect(screen.queryByRole('button', { name })).toBeNull())
    expect(screen.getByText('End of list')).toHaveFocus()
  })
  it('pages sets and explains failed writes', async () => {
    await open()
    await click(/All sets/)
    await click(/Older sets/)
    const newest = await screen.findByRole('button', { name: 'Newest sets' })
    act(() => newest.focus())
    fireEvent.click(newest)
    expect(await screen.findByText('Newest sets', { selector: 'p' })).toHaveFocus()
    fill(/Classifier slug/, 'news')
    await click(/Create set/)
    expect(post).toHaveBeenCalledWith(root, expect.objectContaining({ classifier: 'news' }))
    expect(mockOnSuccess).toHaveBeenCalledWith('Set created.')
    tab('Runs')
    post.mockRejectedValueOnce(Object.assign(new Error(), { code: 'EVAL_QUOTA_EXHAUSTED' }))
    await click(/Start full run/)
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          fallback: expect.stringMatching(/Quota exhausted/),
          displayMessageByCode: expect.objectContaining({
            EVAL_QUOTA_EXHAUSTED: expect.stringMatching(/Quota exhausted/),
          }),
        }),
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
      expect.objectContaining({
        expectedLabels: ['b'],
        source: { kind: 'custom', body: 'Story', title: '' },
      }),
    )
    data.set('key0', 'topic:1')
    data.set('match0', 'on')
    await evals.add('s', data)
    expect(post).toHaveBeenLastCalledWith(
      `${root}/s/cases`,
      expect.objectContaining({
        expectedLabels: ['topic:1', 'b'],
        candidates: expect.arrayContaining([
          expect.objectContaining({ key: 'topic:1', body: 'Sports?' }),
        ]),
      }),
    )
  })
})
