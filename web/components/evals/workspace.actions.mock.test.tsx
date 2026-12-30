import { get, post, patch } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { EvalWorkspace } from './workspace'
import type { Workspace } from '@/types/evals'

const { mockOnError } = vi.hoisted(() => ({ mockOnError: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: vi.fn<() => void>() }))

const page_info = { end_cursor: null, has_next_page: false, start_cursor: null }
const suite = {
  id: 's',
  classifier: 'news',
  created_at: '2026-01-01',
  prompt_id: 'active',
  active_provider: 'openai',
  active_platform_eligible: true,
  versions_next_cursor: null,
  versions: [
    { id: 'draft', provider: 'openai', platform_eligible: true, created_at: '2026-01-02' },
  ],
  precision_floor: 0.29,
  grader_kind: 'classifier',
  can_calibrate: true,
  has_cases: true,
  case_count: 1,
  skipped_case_count: 0,
}
const flags = { keys: [], administrator: true, enabled: true, slot: true, can_write: true }
const workspace = { page_info, results: [suite], ...flags }
const arm = { prompt_version_id: 'active', model: 'm', is_production_equivalent: true }
const run = { id: 'r', created_at: '2026-01-01', status: 'completed', attempts_per_arm: 3 }
const point = { threshold: 0.8, precision: 1, recall: 1, correct: 1, predicted: 1, relevant: 1 }
const savedCase = {
  id: 'c',
  input_snapshot: { title: 'Sample', body: 'News' },
  priority: 'high',
  required: true,
  expected_labels: ['a'],
  candidate_snapshot: [{ key: 'a', title: 'a', body: 'Sports?' }],
}
const responses: Record<string, unknown> = {
  '/api/v1/evals': workspace,
  '/api/v1/evals/s/cases': { page_info, results: [savedCase] },
  '/api/v1/evals/s/runs': { page_info, results: [{ ...run, arms: [arm] }] },
  '/api/v1/evals/s/runs/r': {
    failures: [],
    labels: {},
    versions: {},
    score: { pilot: false, verdict: 'met', targets: [], arms: [] },
  },
  '/api/v1/evals/s/runs/r/active/thresholds': {
    lower: [point],
    upper: [point],
    precisionFloor: 0.9,
    suggestion: { lower: 0.2, upper: 0.8 },
  },
}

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
async function open(tab: 'Cases' | 'Runs' | 'Settings') {
  render(<EvalWorkspace initial={workspace as unknown as Workspace} />)
  await click(/^news/)
  fireEvent.mouseDown(await ready(await screen.findByRole('tab', { name: tab })), { button: 0 })
}
/** Submits a request that fails, then waits for the form to take input again. */
async function failSubmit(request: typeof post, name: RegExp) {
  request.mockRejectedValueOnce(new Error('unavailable'))
  await click(name)
  await waitFor(() => expect(mockOnError).toHaveBeenCalledOnce())
  await ready(screen.getByRole('button', { name }))
}

describe('evaluation forms after a failed request', () => {
  beforeEach(() => {
    for (const mock of [get, post, patch, mockOnError]) mock.mockReset()
    get.mockImplementation(async (path: string) => responses[path])
  })
  it('keeps a typed minimum precision', async () => {
    await open('Settings')
    await fill(/Minimum precision/, '0.5')
    await failSubmit(patch, /Save minimum/)
    expect(screen.getByLabelText(/Minimum precision/)).toHaveValue(0.5)
  })
  it('keeps the comparison ticked until the run is queued', async () => {
    await open('Runs')
    await fill(/^Prompt/, 'draft')
    const compare = screen.getByRole('checkbox', { name: /Compare a draft/ })
    fireEvent.click(compare)
    await failSubmit(post, /Start full run/)
    expect(compare).toBeChecked()
    await click(/Start full run/)
    await waitFor(() => expect(compare).not.toBeChecked())
    expect(post).toHaveBeenLastCalledWith(
      '/api/v1/evals/s/runs',
      expect.objectContaining({ promptVersionIds: ['draft', 'active'] }),
    )
  })
  it('keeps a typed candidate ID', async () => {
    await open('Runs')
    await click(/Full run · Completed/)
    await click(/Thresholds · m$/)
    await fill(/Candidate ID/, 'candidate')
    await failSubmit(post, /Apply suggested/)
    expect(screen.getByLabelText(/Candidate ID/)).toHaveValue('candidate')
  })
  it('keeps the priority dialog open with its picks until the save succeeds', async () => {
    await open('Cases')
    fireEvent.keyDown(await ready(screen.getByRole('button', { name: 'Case actions' })), {
      key: 'Enter',
    })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit priority' }))
    await fill(/^Priority/, 'low')
    await failSubmit(patch, /Save priority/)
    expect(screen.getByLabelText(/^Priority/)).toHaveValue('low')
    await click(/Save priority/)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(patch).toHaveBeenLastCalledWith('/api/v1/evals/s/cases/c', {
      priority: 'low',
      required: true,
    })
  })
})
