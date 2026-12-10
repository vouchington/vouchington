import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReportProofRequest } from '../report-proof-request'

const { requestProof, showError, showSuccess } = vi.hoisted(() => ({
  requestProof: vi.fn<VitestLooseMock>(),
  showError: vi.fn<VitestLooseMock>(),
  showSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/post-proof'), async importOriginal => ({
  ...(await importOriginal()),
  requestPostProof: requestProof,
}))

vi.mock(import('@/lib/on-error'), () => ({ default: showError, onSuccess: showSuccess }))

const future = '2100-01-02T12:30'

describe('ReportProofRequest', () => {
  afterEach(() => vi.resetAllMocks())

  it('rejects a past deadline and shows the submitted deadline after saving', async () => {
    requestProof.mockResolvedValue(undefined)
    render(
      <ReportProofRequest
        reportId='report-1'
        disabled={false}
      />,
    )
    const field = screen.getByLabelText('Proof deadline')
    const submit = screen.getByRole('button', { name: 'Request proof' })
    expect(submit).toBeDisabled()
    fireEvent.change(field, { target: { value: '2000-01-02T12:30' } })
    fireEvent.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a future deadline.')
    expect(requestProof).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: future } })
    fireEvent.click(submit)
    expect(await screen.findByText(/proof requested by/i)).toBeInTheDocument()
    expect(requestProof).toHaveBeenCalledWith('report-1', new Date(future).toISOString())
    expect(showSuccess).toHaveBeenCalledWith('Proof requested')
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
    const field = screen.getByLabelText('Proof deadline')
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
