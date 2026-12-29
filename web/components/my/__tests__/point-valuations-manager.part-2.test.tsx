import '@/test-helpers/next-navigation.mock-support'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  initialPointValuationData,
  installPointValuationMockResponses,
  mockCreatePointValuation,
  mockDeletePointValuation,
  mockPointValuationOnError,
  mockPointValuationOnSuccess,
  mockUpdatePointValuation,
} from '@/test-helpers/components/my/point-valuations-manager.mock-support'
// Imported after the mock helper so its vi.mock factories run first.
import { PointValuationsManager } from '../point-valuations-manager'

describe('PointValuationsManager Integration Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    installPointValuationMockResponses()
  })

  it('keeps edits available to copy when the valuation was deleted', async () => {
    const error = new ApiError('Row not found', 404)
    mockUpdatePointValuation.mockRejectedValueOnce(error)
    render(<PointValuationsManager initialData={initialPointValuationData} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getAllByLabelText('Value per point')[0]!, { target: { value: '2.0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(mockPointValuationOnError).toHaveBeenCalledWith(
        error,
        expect.objectContaining({
          fallback: 'This entry is no longer available. Copy your changes before reloading.',
          useServerMessage: false,
        }),
      )
    })
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(screen.getAllByLabelText('Value per point')[0]!).toHaveValue('2.0')
  })

  it('supports deleting a point valuation with confirmation', async () => {
    render(<PointValuationsManager initialData={initialPointValuationData} />)

    const removeButton = screen.getByRole('button', { name: /Remove/i })
    fireEvent.click(removeButton)

    // Confirm prompt should be visible
    expect(screen.getByText('Remove?')).toBeInTheDocument()

    const cancelButton = screen.getByRole('button', { name: /Cancel/i })
    fireEvent.click(cancelButton)
    expect(screen.queryByText('Remove?')).not.toBeInTheDocument()

    // Confirm deletion actually deletes
    fireEvent.click(screen.getByRole('button', { name: /Remove/i }))
    const confirmButton = screen.getByRole('button', { name: /Confirm/i })
    await act(async () => {
      fireEvent.click(confirmButton)
    })

    await waitFor(() => {
      expect(mockDeletePointValuation).toHaveBeenCalledWith('pv-1')
      expect(mockPointValuationOnSuccess).toHaveBeenCalledWith('Point valuation removed')
      expect(screen.queryByText('Chase Ultimate Rewards')).not.toBeInTheDocument()
    })
  })

  it('validates no program selected when form is submitted without a program', () => {
    const { container } = render(<PointValuationsManager initialData={initialPointValuationData} />)
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    expect(mockPointValuationOnError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ fallback: 'Please select a rewards program' }),
    )
  })

  it('handles API error when adding a point valuation', async () => {
    mockCreatePointValuation.mockRejectedValueOnce(new Error('Network error'))
    render(<PointValuationsManager initialData={initialPointValuationData} />)

    const autocompleteInput = screen.getByTestId('mock-topic-autocomplete-input')
    fireEvent.change(autocompleteInput, { target: { value: 'prog-2' } })

    const cppInput = screen.getByLabelText('Value per point')
    fireEvent.change(cppInput, { target: { value: '2.0' } })

    const submitAddButton = screen.getByRole('button', { name: /^Add$/ })
    await act(async () => {
      fireEvent.click(submitAddButton)
    })

    await waitFor(() => {
      expect(mockPointValuationOnError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ fallback: 'Failed to add point valuation' }),
      )
      expect(screen.getByText('Chase Ultimate Rewards')).toBeInTheDocument()
    })
  })

  it('handles API error when updating a point valuation', async () => {
    mockUpdatePointValuation.mockRejectedValueOnce(new Error('Network error'))
    render(<PointValuationsManager initialData={initialPointValuationData} />)

    const editButton = screen.getByRole('button', { name: /Edit/i })
    fireEvent.click(editButton)

    const cppInput = screen.getAllByLabelText('Value per point')[0]!
    fireEvent.change(cppInput, { target: { value: '2.0' } })

    const saveButton = screen.getByRole('button', { name: /Save/i })
    await act(async () => {
      fireEvent.click(saveButton)
    })

    await waitFor(() => {
      expect(mockPointValuationOnError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ fallback: 'Failed to update point valuation' }),
      )
    })
  })

  it('handles API error when deleting a point valuation', async () => {
    mockDeletePointValuation.mockRejectedValueOnce(new Error('Network error'))
    render(<PointValuationsManager initialData={initialPointValuationData} />)

    const removeButton = screen.getByRole('button', { name: /Remove/i })
    fireEvent.click(removeButton)

    const confirmButton = screen.getByRole('button', { name: /Confirm/i })
    await act(async () => {
      fireEvent.click(confirmButton)
    })

    await waitFor(() => {
      expect(mockPointValuationOnError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ fallback: 'Failed to remove point valuation' }),
      )
      expect(screen.getByText('Chase Ultimate Rewards')).toBeInTheDocument()
    })
  })

  it('locks the add form while a slow save runs, and keeps the draft when it fails', async () => {
    const save = Promise.withResolvers<never>()
    mockCreatePointValuation.mockReturnValueOnce(save.promise)
    render(<PointValuationsManager initialData={initialPointValuationData} />)
    const topic = screen.getByTestId('mock-topic-autocomplete-input')
    fireEvent.change(topic, { target: { value: 'prog-2' } })
    const value = screen.getByLabelText('Value per point')
    fireEvent.change(value, { target: { value: '0.02' } })
    fireEvent.click(screen.getByRole('button', { name: /^Add$/ }))

    await waitFor(() => expect(value).toBeDisabled())
    expect(topic).toBeDisabled()
    expect(screen.getByLabelText('Note (optional)')).toBeDisabled()
    save.reject(new Error('Network error'))
    await waitFor(() => expect(value).toBeEnabled())
    expect(value).toHaveValue('0.02')
  })

  it('locks the edit form while a slow save runs, and keeps the draft when it fails', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdatePointValuation.mockReturnValueOnce(save.promise)
    render(<PointValuationsManager initialData={initialPointValuationData} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const note = screen.getByLabelText('Note')
    fireEvent.change(note, { target: { value: 'Slow note' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(note).toBeDisabled())
    expect(screen.getAllByLabelText('Value per point')[0]).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    save.reject(new Error('Network error'))
    await waitFor(() => expect(note).toBeEnabled())
    expect(note).toHaveValue('Slow note')
  })

  it('keeps the valuation draft of a failed save and the draft of the row opened meanwhile', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdatePointValuation.mockReturnValueOnce(save.promise)
    const [chase] = initialPointValuationData.results
    const amex = {
      ...chase!,
      id: 'pv-2',
      rewards_program: { id: 'prog-2', name: 'Amex Membership Rewards', slug: 'amex-mr' },
    }
    render(
      <PointValuationsManager
        initialData={{ ...initialPointValuationData, results: [chase!, amex] }}
      />,
    )
    const [first, second] = screen.getAllByRole('listitem').map(row => within(row))
    const press = (row: typeof first, name: string) =>
      fireEvent.click(row!.getByRole('button', { name }))
    const type = (row: typeof first, value: string) =>
      fireEvent.change(row!.getByLabelText('Note'), { target: { value } })

    press(first, 'Edit')
    type(first, 'First draft')
    press(first, 'Save')
    await waitFor(() => expect(mockUpdatePointValuation).toHaveBeenCalledOnce())
    press(second, 'Edit')
    type(second, 'Second draft')
    await act(async () => save.reject(new Error('Network error')))

    expect(second!.getByLabelText('Note')).toHaveValue('Second draft')
    press(first, 'Edit')
    expect(first!.getByLabelText('Note')).toHaveValue('First draft')
    press(second, 'Edit')
    expect(second!.getByLabelText('Note')).toHaveValue('Second draft')

    press(second, 'Cancel')
    press(second, 'Edit')
    expect(second!.getByLabelText('Note')).not.toHaveValue('Second draft')
  })
})
