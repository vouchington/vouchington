import '@/test-helpers/next-navigation.mock-support'
import { ApiError } from '@vouchington/api-client'
import { captureException } from '@sentry/nextjs'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PersonalEvals } from '../personal-evals'

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<typeof captureException>() }))

const { get, put, post, remove, create } = vi.hoisted(() => ({
  create: vi.fn<VitestLooseMock>(),
  get: vi.fn<VitestLooseMock>(),
  put: vi.fn<VitestLooseMock>(),
  post: vi.fn<VitestLooseMock>(),
  remove: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/personal-evals'), async original => ({
  ...(await original()),
  personalEvals: () => ({ load: get, save: put, create, remove, run: post }),
}))

const options = {
  runs: [
    {
      id: '01900000-0000-7000-8000-000000000001',
      classifier_slug: 'community-moderation',
      created_at: '2026-12-15T12:30:00.000Z',
      set_id: 'suite-aaaaaaaaaaaa',
      model: 'gemini-3.5-flash',
      status: 'completed',
      passed: 2,
      failed: 1,
      errors: 0,
    },
  ],
  keys: [{ provider: 'gemini', id: 'credential', last_four: '1234' }],
  models: { gemini: 'test-decision-model' },
  sets: [
    {
      source_visibilities: ['custom'],
      id: 'suite-aaaaaaaaaaaa',
      classifier_slug: 'community-moderation',
      created_at: '2026-12-15T12:30:00.000Z',
      preview: 'Mentions dogs · A cat',
      provider: 'gemini',
      production: 'gemini-3.5-flash',
    },
  ],
  next_cursor: 'cursor',
}
async function click(name: string) {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}
describe('Personal evals', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    post.mockResolvedValue({ id: '01900000-0000-7000-8000-000000000002' })
    get.mockResolvedValue(options)
  })
  it('shows the empty state when no suites are available', async () => {
    get.mockResolvedValueOnce({ ...options, sets: [] })
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    expect(await screen.findByText('No active eval suites yet.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Run suite/ })).toBeNull()
  })
  it('hides an OpenAI suite from a Gemini key', async () => {
    get.mockResolvedValueOnce({
      ...options,
      sets: [{ ...options.sets[0], provider: 'openai', production: 'gpt-6-luna' }],
    })
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    expect(await screen.findByText(/1234/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Run suite/ })).toBeNull()
  })
  it('warns about a different model and keeps suite identity after paging', async () => {
    get.mockResolvedValueOnce(options).mockResolvedValueOnce({
      ...options,
      sets: [
        {
          source_visibilities: ['public', 'custom'],
          id: 'suite-bbbbbbbbbbbb',
          classifier_slug: 'community-moderation',
          created_at: '2026-12-15T12:30:00.000Z',
          preview: null,
          provider: 'gemini',
          production: 'gemini-3.5-flash',
        },
      ],
      next_cursor: null,
    })
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    expect(
      await screen.findByText(
        'This run uses test-decision-model. Production uses gemini-3.5-flash.',
      ),
    ).toBeVisible()
    const first = 'Run suite community moderation · 2026-12-15 12:30:00.000Z · #aaaaaaaa'
    expect(screen.getByRole('button', { name: first })).toBeVisible()
    await click('Older suites')
    await screen.findByRole('button', { name: /#bbbbbbbb$/ })
    expect(
      screen.getByText(
        /Suite community moderation · 2026-12-15 12:30:00.000Z · #aaaaaaaa · Passed/,
      ),
    ).toBeVisible()
    await click('Run suite community moderation · 2026-12-15 12:30:00.000Z · #bbbbbbbb')
    expect(await screen.findByText('Eval queued.')).toBeVisible()
    expect(post).toHaveBeenCalledWith('suite-bbbbbbbbbbbb', 'credential')
  })
  it('keeps the focus in the list when "Older suites" reaches the last page', async () => {
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    get.mockResolvedValue({ ...options, next_cursor: null })
    const older = await screen.findByRole('button', { name: 'Older suites' })
    await waitFor(() => expect(older).toBeEnabled())
    act(() => older.focus())
    fireEvent.click(older)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Older suites' })).toBeNull())
    expect(screen.getByText('End of list')).toHaveFocus()
  })
  it('clears credentials, creates a custom case and revokes the selected key', async () => {
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    const input = await screen.findByLabelText('API key')
    await waitFor(() => expect(input).toBeEnabled())
    fireEvent.change(input, { target: { value: 'test-credential' } })
    await click('Save key')
    expect(await screen.findByText('Key verified and saved.')).toBeVisible()
    expect(input).toHaveValue('')
    expect(put).toHaveBeenCalledWith('openai', 'test-credential')
    fireEvent.change(screen.getByLabelText('Rule to test'), { target: { value: 'Mentions dogs' } })
    fireEvent.change(screen.getByLabelText('Sample text'), { target: { value: 'A cat' } })
    const approve = screen.getByRole('radio', { name: 'Approve' })
    await waitFor(() => expect(approve).toBeEnabled())
    fireEvent.click(approve)
    expect(
      screen.getByText(/Write the rule as a description of the posts to approve/),
    ).toBeVisible()
    await click('Create a shared community suite')
    expect(await screen.findByText('Suite created. Choose a key to run it.')).toBeVisible()
    expect(create).toHaveBeenCalledWith('Mentions dogs', 'A cat', false, 'approve')
    await click('Remove key')
    await waitFor(() => expect(remove).toHaveBeenCalledWith('credential'))
  })
  it('keeps the picked rule action and clears the example after creating a suite', async () => {
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    const rule = await screen.findByLabelText('Rule to test')
    const sample = screen.getByLabelText('Sample text')
    const matches = screen.getByRole('checkbox', { name: /match/i })
    const approve = screen.getByRole('radio', { name: 'Approve' })
    // The form is disabled while it loads, and a disabled control ignores clicks.
    await waitFor(() => expect(approve).toBeEnabled())
    fireEvent.change(rule, { target: { value: 'Mentions dogs' } })
    fireEvent.change(sample, { target: { value: 'A cat' } })
    fireEvent.click(matches)
    fireEvent.click(approve)
    expect(matches).toBeChecked()
    expect(approve).toBeChecked()
    await click('Create a shared community suite')
    expect(await screen.findByText('Suite created. Choose a key to run it.')).toBeVisible()
    await waitFor(() => expect(rule).toHaveValue(''))
    expect(sample).toHaveValue('')
    expect(matches).not.toBeChecked()
    expect(approve).toBeChecked()
  })
  it('keeps the queued confirmation when refreshing results fails', async () => {
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    const preview = await screen.findByText('Mentions dogs · A cat')
    expect(preview).toHaveAttribute('lang', '')
    expect(preview).toHaveAttribute('dir', 'auto')
    expect(
      screen.getByText(/community moderation · 2026-12-15 12:30:00.000Z · #aaaaaaaa · Passed: 2/),
    ).toBeVisible()
    get.mockRejectedValueOnce(new Error('offline'))
    await click('Run suite community moderation · 2026-12-15 12:30:00.000Z · #aaaaaaaa')
    expect(await screen.findByText('Eval queued.')).toBeVisible()
    expect(screen.getByText(/^Run .* · #00000002$/)).toBeVisible()
    expect(screen.getByText(/^Run .* · #00000001 · gemini/)).toBeVisible()
    expect(screen.getByText(/Couldn’t refresh/)).toBeVisible()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(post).toHaveBeenCalledTimes(1)
  })
  it('reports a failed write without confirming or reloading', async () => {
    post.mockRejectedValueOnce(new Error('sensitive'))
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    await click('Run suite community moderation · 2026-12-15 12:30:00.000Z · #aaaaaaaa')
    expect(await screen.findByText(/Couldn’t complete/)).toBeVisible()
    expect(screen.queryByText('Eval queued.')).toBeNull()
    expect(captureException).toHaveBeenCalledOnce()
    const reports = vi.mocked(captureException).mock.calls
    expect(reports[0]?.[0]).toMatchObject({ message: 'Personal eval action failed' })
    expect(JSON.stringify(reports)).not.toContain('sensitive')
    expect(get).toHaveBeenCalledTimes(1)
  })
  it('distinguishes unavailable validation without reporting the submitted credential', async () => {
    put.mockRejectedValueOnce(new ApiError('sensitive', 503))
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    const input = await screen.findByLabelText('API key')
    await waitFor(() => expect(input).toBeEnabled())
    fireEvent.change(input, { target: { value: 'sensitive' } })
    await click('Save key')
    expect(await screen.findByText(/Service temporarily unavailable/)).toBeVisible()
    expect(screen.queryByText(/Check your key|sensitive/)).toBeNull()
    expect(JSON.stringify(vi.mocked(captureException).mock.calls)).not.toContain('sensitive')
    expect(input).toHaveValue('')
  })
  it('clears a rejected credential and keeps it out of notices and reports', async () => {
    put.mockRejectedValueOnce(new Error('test-credential'))
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    const input = await screen.findByLabelText('API key')
    await waitFor(() => expect(input).toBeEnabled())
    fireEvent.change(input, { target: { value: 'test-credential' } })
    await click('Save key')
    expect(await screen.findByText(/Couldn’t complete/)).toBeVisible()
    expect(input).toHaveValue('')
    expect(screen.queryByText(/test-credential/)).toBeNull()
    expect(vi.mocked(captureException).mock.calls[0]?.[0]).toMatchObject({
      message: 'Personal eval action failed',
    })
  })
  it('never displays raw page errors', async () => {
    get.mockRejectedValueOnce(new Error('sensitive'))
    render(<PersonalEvals slug='books' />)
    await click('Personal eval keys')
    expect(await screen.findByText(/Couldn’t refresh/)).toBeVisible()
    await click('Personal eval keys')
    get.mockRejectedValueOnce(new Error('sensitive'))
    await click('Refresh suites and results')
    expect(await screen.findByText(/Couldn’t refresh/)).toBeVisible()
    expect(screen.queryByText('sensitive')).toBeNull()
  })
})
