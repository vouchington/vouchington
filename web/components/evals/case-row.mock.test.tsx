import '@/test-helpers/next-navigation.mock-support'
import { get, post } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AdminEvalsPage from '@/app/admin/evals/page'
import { Personal } from './personal'
import type { Model } from './use-eval-workspace'

const { mockOnError } = vi.hoisted(() => ({ mockOnError: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: async () => (k: string) => k,
}))
vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: vi.fn<() => void>() }))
vi.mock(import('@/lib/auth/require-admin'), () => ({ requireAdmin: vi.fn<VitestLooseMock>() }))

const page_info = { end_cursor: null, has_next_page: false, start_cursor: null }
const suite = {
  id: 's',
  classifier: 'news',
  created_at: '2026-01-01',
  prompt_id: 'active',
  active_provider: 'openai',
  active_platform_eligible: true,
  versions_next_cursor: null,
  versions: [],
  precision_floor: 0.29,
  grader_kind: 'classifier',
  has_cases: true,
  case_count: 1,
  skipped_case_count: 0,
}
const flags = { keys: [], administrator: true, enabled: true, slot: true, can_write: true }
const savedCase = {
  id: 'c',
  input_snapshot: { title: 'Sample', body: 'News' },
  priority: 'high',
  required: true,
  expected_labels: ['a'],
  skip_reason: null as string | null,
}

async function openSet(set: typeof suite, skip_reason: string | null) {
  get.mockImplementation(async (path: string) => {
    if (path === '/api/v1/evals') return { page_info, results: [set], ...flags }
    const results = path.endsWith('/cases') ? [{ ...savedCase, skip_reason }] : []
    return { page_info, results }
  })
  render(await AdminEvalsPage())
  fireEvent.click(screen.getByRole('button', { name: 'news' }))
  await screen.findByRole('tab', { name: 'Cases' })
}
async function openRuns() {
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Runs' }), { button: 0 })
  return screen.findByLabelText(/^Prompt/)
}

describe('eval cases a run leaves out', () => {
  beforeEach(() => {
    for (const mock of [get, post, mockOnError]) mock.mockReset()
  })
  it.each([
    ['rule_action_changed', /rule action changed after this case was saved/],
    ['source_deleted', /source was deleted more than 90 days ago/],
  ])('marks a case left out for %s and offers no run for it', async (skipReason, reason) => {
    await openSet({ ...suite, has_cases: false, case_count: 0, skipped_case_count: 1 }, skipReason)
    expect(screen.getByText('Not running')).toBeVisible()
    expect(screen.getByText(reason)).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Cases · 0 · 1 not running' })).toBeVisible()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Case actions' }), { key: 'Enter' })
    expect(await screen.findByRole('menuitem', { name: 'Archive case' })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: 'Run pilot' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await openRuns()
    expect(screen.getByText(/No saved case can run/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Start full run' })).toBeNull()
  })
  it('counts the left out cases beside the running ones in the set list', async () => {
    get.mockResolvedValue({ page_info, results: [{ ...suite, skipped_case_count: 2 }], ...flags })
    render(await AdminEvalsPage())
    expect(screen.getByRole('cell', { name: /2 not running/ })).toBeVisible()
  })
  it('explains a run refused because the rule action changed', async () => {
    await openSet(suite, null)
    await openRuns()
    post.mockRejectedValueOnce(
      Object.assign(new Error(), { code: 'EVAL_CASES_RULE_ACTION_CHANGED' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Start full run' }))
    const message = expect.stringMatching(/the rule action changed/)
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          fallback: message,
          displayMessageByCode: { EVAL_CASES_RULE_ACTION_CHANGED: message },
        }),
      ),
    )
  })
  it('explains a refused pilot without speaking for the other cases', async () => {
    await openSet(suite, null)
    post.mockRejectedValueOnce(
      Object.assign(new Error(), { code: 'EVAL_CASE_RULE_ACTION_CHANGED' }),
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'Case actions' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Run pilot' }))
    const message = expect.stringMatching(/after this case was saved/)
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          fallback: message,
          displayMessageByCode: { EVAL_CASE_RULE_ACTION_CHANGED: message },
        }),
      ),
    )
  })
  it('tells someone who picks Approve in the personal form what the rule should say', () => {
    const workspace = { ...flags, keys: [{ id: 'k', provider: 'openai', last_four: '5678' }] }
    const model = { workspace: { ...workspace, slot: false }, communityId: 'c' }
    render(<Personal model={model as unknown as Model} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Approve' }))
    expect(screen.getByText(/description of the posts to approve/)).toBeVisible()
  })
})
