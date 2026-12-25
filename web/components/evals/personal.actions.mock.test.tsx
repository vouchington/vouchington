import { get, post } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Personal } from './personal'
import { useEvalWorkspace } from './use-eval-workspace'
import type { Workspace } from '@/types/evals'

const { mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))

const workspace = {
  keys: [{ id: 'k', provider: 'openai', last_four: '5678' }],
  results: [],
  page_info: { end_cursor: null, has_next_page: false, start_cursor: null },
  slot: false,
  enabled: true,
  can_write: true,
}

function Form() {
  const model = useEvalWorkspace({
    initial: workspace as unknown as Workspace,
    communityId: 'c',
  })
  return <Personal model={model} />
}

describe('personal eval form after a submit', () => {
  it('keeps the picked rule action and clears the example', async () => {
    get.mockResolvedValue(workspace)
    post.mockResolvedValue({ id: 's' })
    render(<Form />)
    const text = screen.getByLabelText(/Custom text/)
    const rule = screen.getByLabelText(/^Rule$/)
    const matches = screen.getByRole('checkbox', { name: 'Expected match' })
    const approve = screen.getByRole('radio', { name: 'Approve' })
    await waitFor(() => expect(approve).toBeEnabled())
    fireEvent.change(text, { target: { value: 'News' } })
    fireEvent.change(rule, { target: { value: 'Relevant?' } })
    fireEvent.click(matches)
    fireEvent.click(approve)
    expect(matches).toBeChecked()
    expect(approve).toBeChecked()
    fireEvent.click(screen.getByText('Create custom set'))
    await waitFor(() => expect(mockOnSuccess).toHaveBeenCalled())
    await waitFor(() => expect(text).toHaveValue(''))
    expect(rule).toHaveValue('')
    expect(matches).not.toBeChecked()
    expect(approve).toBeChecked()
  })

  it('keeps the typed example and rule when the create fails', async () => {
    get.mockResolvedValue(workspace)
    post.mockRejectedValue(new Error('unavailable'))
    render(<Form />)
    const text = screen.getByLabelText(/Custom text/)
    const rule = screen.getByLabelText(/^Rule$/)
    const matches = screen.getByRole('checkbox', { name: 'Expected match' })
    fireEvent.change(text, { target: { value: 'News' } })
    fireEvent.change(rule, { target: { value: 'Relevant?' } })
    fireEvent.click(matches)
    fireEvent.click(screen.getByText('Create custom set'))

    await waitFor(() => expect(mockOnError).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Approve' })).toBeEnabled())
    expect(text).toHaveValue('News')
    expect(rule).toHaveValue('Relevant?')
    expect(matches).toBeChecked()
  })
})
