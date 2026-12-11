import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ReportProofRequest } from '../report-proof-request'

const { requestProof, getSettings, showError, showSuccess } = vi.hoisted(() => ({
  requestProof: vi.fn<VitestLooseMock>(),
  getSettings: vi.fn<VitestLooseMock>(),
  showError: vi.fn<VitestLooseMock>(),
  showSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/post-proof'), async importOriginal => ({
  ...(await importOriginal()),
  requestPostProof: requestProof,
  getProofDeadlineSettings: getSettings,
}))

vi.mock(import('@/lib/on-error'), () => ({ default: showError, onSuccess: showSuccess }))

const futureDate = new Date(Date.now() + 30 * 24 * 3_600_000)
const future = new Date(futureDate.getTime() - futureDate.getTimezoneOffset() * 60_000)
  .toISOString()
  .slice(0, 16)

describe('ReportProofRequest', () => {
  beforeEach(() => getSettings.mockResolvedValue({ defaultHours: 168, minimumHours: 72 }))
  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
  })

  it('refreshes an untouched minimum-length suggestion at submission', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T09:00:00.000Z'))
    getSettings.mockResolvedValue({ defaultHours: 72, minimumHours: 72 })
    requestProof.mockResolvedValue(undefined)
    render(
      <ReportProofRequest
        reportId='report-1'
        disabled={false}
      />,
    )
    const field = await screen.findByLabelText('Proof deadline')
    await waitFor(() => expect(field).not.toHaveValue(''))
    vi.setSystemTime(new Date('2026-12-01T09:02:00.000Z'))
    fireEvent.click(screen.getByRole('button', { name: 'Request proof' }))
    await waitFor(() =>
      expect(requestProof).toHaveBeenCalledWith('report-1', '2026-12-04T09:03:00.000Z'),
    )
  })

  it('preserves an explicitly edited deadline after time passes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T09:00:00.000Z'))
    getSettings.mockResolvedValue({ defaultHours: 72, minimumHours: 72 })
    requestProof.mockResolvedValue(undefined)
    render(
      <ReportProofRequest
        reportId='report-1'
        disabled={false}
      />,
    )
    const field = await screen.findByLabelText('Proof deadline')
    await waitFor(() => expect(field).not.toHaveValue(''))
    const explicitDate = new Date(Date.now() + 96 * 3_600_000)
    const localDate = new Date(explicitDate.getTime() - explicitDate.getTimezoneOffset() * 60_000)
    fireEvent.change(field, { target: { value: localDate.toISOString().slice(0, 16) } })
    vi.setSystemTime(new Date('2026-12-01T09:02:00.000Z'))
    fireEvent.click(screen.getByRole('button', { name: 'Request proof' }))
    await waitFor(() =>
      expect(requestProof).toHaveBeenCalledWith('report-1', explicitDate.toISOString()),
    )
  })

  it('uses the configured default and enforces the configured minimum', async () => {
    getSettings.mockResolvedValue({ defaultHours: 3, minimumHours: 1 })
    render(
      <ReportProofRequest
        reportId='report-1'
        disabled={false}
      />,
    )
    const field = await screen.findByLabelText('Proof deadline')
    await waitFor(() => expect(field).not.toHaveValue(''))
    const chosen = new Date((field as HTMLInputElement).value).getTime()
    expect(chosen - Date.now()).toBeGreaterThanOrEqual(3 * 3_600_000 - 1_000)
    expect(chosen - Date.now()).toBeLessThan(3 * 3_600_000 + 60_000)
    const tooSoon = new Date(Date.now() + 30 * 60_000)
    const local = new Date(tooSoon.getTime() - tooSoon.getTimezoneOffset() * 60_000)
    fireEvent.change(field, { target: { value: local.toISOString().slice(0, 16) } })
    fireEvent.click(screen.getByRole('button', { name: 'Request proof' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a deadline at least 1 h from now.')
    expect(requestProof).not.toHaveBeenCalled()
  })

  it('rejects a past deadline and shows the submitted deadline after saving', async () => {
    requestProof.mockResolvedValue(undefined)
    render(
      <ReportProofRequest
        reportId='report-1'
        disabled={false}
      />,
    )
    const field = await screen.findByLabelText('Proof deadline')
    await waitFor(() => expect(field).not.toHaveValue(''))
    const initialDeadline = new Date((field as HTMLInputElement).value).getTime()
    expect(initialDeadline - Date.now()).toBeGreaterThan(7 * 24 * 3_600_000 - 1_000)
    expect(initialDeadline - Date.now()).toBeLessThan(7 * 24 * 3_600_000 + 60_000)
    const submit = screen.getByRole('button', { name: 'Request proof' })
    expect(submit).toBeEnabled()
    fireEvent.change(field, { target: { value: '2000-01-02T12:30' } })
    fireEvent.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a deadline at least 72 h from now.')
    expect(requestProof).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: future } })
    fireEvent.click(submit)
    expect(await screen.findByText(/proof requested by/i)).toBeInTheDocument()
    expect(requestProof).toHaveBeenCalledWith('report-1', new Date(future).toISOString())
    expect(showSuccess).toHaveBeenCalledWith('Proof requested')
  })

  it('offers a retry if deadline settings cannot be loaded', async () => {
    getSettings.mockRejectedValueOnce(new Error('unavailable'))
    render(
      <ReportProofRequest
        reportId='report-1'
        disabled={false}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Retry loading proof' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Request proof' })).toBeEnabled())
  })

  it('leaves a failed request editable and shows its error', async () => {
    const error = new Error('Request failed')
    requestProof.mockRejectedValue(error)
    render(
      <ReportProofRequest
        reportId='report-2'
        disabled={false}
      />,
    )
    const field = await screen.findByLabelText('Proof deadline')
    await waitFor(() => expect(field).not.toHaveValue(''))
    fireEvent.change(field, { target: { value: future } })
    const submit = screen.getByRole('button', { name: 'Request proof' })
    fireEvent.click(submit)

    await waitFor(() =>
      expect(showError).toHaveBeenCalledWith(error, {
        fallback: 'Could not request proof.',
      }),
    )
    expect(field).toHaveValue(future)
    expect(submit).toBeEnabled()
    expect(showSuccess).not.toHaveBeenCalled()
  })
})
