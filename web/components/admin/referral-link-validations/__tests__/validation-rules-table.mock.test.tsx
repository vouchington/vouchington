import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ValidationRuleForm } from '../validation-rule-form'
import { ValidationRulesTable } from '../validation-rules-table'
import { deleteReferralLinkValidationRule } from '@/lib/api/client/referral-link-validations'
import onError, { onSuccess } from '@/lib/on-error'

vi.mock(import('@/lib/api/client/referral-link-validations'), () => ({
  deleteReferralLinkValidationRule: vi.fn<VitestLooseMock>(),
  createReferralLinkValidationRule: vi.fn<VitestLooseMock>(),
  updateReferralLinkValidationRule: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

type ValidationRuleFormProps = React.ComponentProps<typeof ValidationRuleForm>

let finishSave: () => void

// ValidationRuleForm is rendered inside ValidationRulesTable; stub it out
vi.mock(import('../validation-rule-form'), () => ({
  ValidationRuleForm: ({ existing, onSaved, onCancel }: ValidationRuleFormProps) => (
    <div data-testid='mock-validation-rule-form'>
      <button
        type='button'
        onClick={onCancel}
      >
        Cancel Form
      </button>
      <button
        type='button'
        onClick={() => {
          finishSave = () => onSaved?.({ ...existing!, user_error_text: 'Use your own link' })
        }}
      >
        Save {existing?.hostname}
      </button>
    </div>
  ),
}))

// AdminTableShell passes through children
vi.mock(
  import('@/components/admin/admin-table-shell'),
  () =>
    ({
      AdminTableShell: ({
        children,
        isEmpty,
        emptyMessage,
      }: {
        children: React.ReactNode
        isEmpty: boolean
        emptyMessage: string
      }) => (isEmpty ? <p>{emptyMessage}</p> : <div>{children}</div>),
    }) as unknown as typeof import('@/components/admin/admin-table-shell'),
)

const mockDelete = vi.mocked(deleteReferralLinkValidationRule)
const mockOnError = vi.mocked(onError)
const mockOnSuccess = vi.mocked(onSuccess)

const rule = {
  id: 'rule-1',
  referral_program_link_validation_id: 'val-1',
  hostname: 'chase.com',
  pathname: '/ref/%',
  is_referral_link_url: true,
  is_invalid_referral_link_url: false,
  user_error_text: null,
  example_urls: ['https://chase.com/ref/you'],
}

describe('ValidationRulesTable', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders empty state when no rules', () => {
    render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[]}
      />,
    )
    expect(screen.getByText('No rules yet. Add one above.')).toBeInTheDocument()
  })

  it('renders rules table with rule data', () => {
    render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[rule]}
      />,
    )
    expect(screen.getByText('chase.com')).toBeInTheDocument()
    expect(screen.getByText('/ref/%')).toBeInTheDocument()
  })

  it('calls deleteReferralLinkValidationRule after confirming delete dialog', async () => {
    mockDelete.mockResolvedValueOnce(undefined)

    const { container } = render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[rule]}
      />,
    )

    // Click the delete trigger to open the confirmation dialog
    fireEvent.click(container.querySelector(`[data-pw="rule-delete-${rule.id}"]`)!)

    expect(
      await screen.findByText('This permanently removes the selected validation rule.'),
    ).toBeInTheDocument()

    // Confirm via the dialog action button (AlertDialogAction with "Delete" text)
    const allDeleteBtns = await screen.findAllByRole('button', { name: /^delete$/i })
    fireEvent.click(allDeleteBtns.at(-1)!)

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('val-1', 'rule-1')
    })
    expect(mockOnSuccess).toHaveBeenCalledWith('Rule deleted')
  })

  it('describes the delete confirmation dialog for assistive technology', async () => {
    const { container } = render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[rule]}
      />,
    )

    fireEvent.click(container.querySelector(`[data-pw="rule-delete-${rule.id}"]`)!)

    expect(
      await screen.findByText('This permanently removes the selected validation rule.'),
    ).toBeInTheDocument()
  })

  it('calls onError when delete fails', async () => {
    mockDelete.mockRejectedValueOnce(new Error('Delete failed'))

    const { container } = render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[rule]}
      />,
    )

    fireEvent.click(container.querySelector(`[data-pw="rule-delete-${rule.id}"]`)!)
    const allDeleteBtns = await screen.findAllByRole('button', { name: /^delete$/i })
    fireEvent.click(allDeleteBtns.at(-1)!)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ fallback: 'Failed to delete rule' }),
      )
    })
  })

  it('keeps the rule you opened when an earlier save finishes', () => {
    const { container } = render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[rule, { ...rule, id: 'rule-2', hostname: 'amex.com' }]}
      />,
    )

    fireEvent.click(container.querySelector('[data-pw="rule-edit-rule-1"]')!)
    fireEvent.click(screen.getByRole('button', { name: 'Save chase.com' }))
    fireEvent.click(container.querySelector('[data-pw="rule-edit-rule-2"]')!)
    act(() => finishSave())

    expect(screen.getByText('Use your own link')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save amex.com' })).toBeInTheDocument()
  })

  it('keeps each rule locked until its own delete finishes', async () => {
    const fail = new Map<string, () => void>()
    mockDelete.mockImplementation(
      (_validationId: string, id: string) =>
        new Promise((_resolve, reject) => {
          fail.set(id, () => reject(new Error('Delete failed')))
        }),
    )
    const { container } = render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[rule, { ...rule, id: 'rule-2', hostname: 'amex.com' }]}
      />,
    )
    const button = (id: string) => container.querySelector(`[data-pw="rule-delete-${id}"]`)!
    function confirmDelete(id: string) {
      fireEvent.click(button(id))
      fireEvent.click(document.querySelector('[data-pw="validation-rules-table-delete"]')!)
    }

    confirmDelete('rule-1')
    confirmDelete('rule-2')
    expect(button('rule-1')).toBeDisabled()
    expect(button('rule-2')).toBeDisabled()

    await act(async () => fail.get('rule-2')!())
    expect(button('rule-2')).toBeEnabled()
    expect(button('rule-1')).toBeDisabled()

    await act(async () => fail.get('rule-1')!())
    expect(button('rule-1')).toBeEnabled()
  })

  it('keeps the keyboard focus through an edit and a delete', async () => {
    mockDelete.mockResolvedValue(undefined as never)
    render(
      <ValidationRulesTable
        validationId='val-1'
        initialRules={[rule, { ...rule, id: 'rule-2', hostname: 'amex.com' }]}
      />,
    )
    const button = (id: string) => document.querySelector<HTMLElement>(`[data-pw="${id}"]`)!
    function press(element: HTMLElement) {
      element.focus()
      fireEvent.click(element)
    }

    press(button('rule-edit-rule-2'))
    expect(screen.getByRole('button', { name: 'Cancel Form' })).toHaveFocus()
    press(screen.getByRole('button', { name: 'Cancel Form' }))
    expect(button('rule-edit-rule-2')).toHaveFocus()

    press(button('rule-delete-rule-1'))
    press(button('validation-rules-table-delete'))
    await waitFor(() => expect(button('rule-delete-rule-1')).toBeNull())
    await waitFor(() => expect(button('rule-edit-rule-2')).toHaveFocus())
  })
})
