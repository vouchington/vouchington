import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { AppealDetailDialog } from './appeal-detail-dialog'
import { makeAppeal } from '@/test-helpers/appeals-client-fixtures'

describe('AppealDetailDialog', () => {
  it('reviews and resolves a warning appeal whose appellant is hidden', () => {
    const onResolve = vi.fn<() => void>()
    render(
      <AppealDetailDialog
        appeal={makeAppeal({
          appellant_user_id: null,
          sent_at: '2026-01-02T00:00:00Z',
          staff_context: {
            appellant: null,
            original_decision: { internal_reason: 'Broke a rule', actor: null },
          },
        })}
        viewerRole='moderator'
        disabled={false}
        onClose={vi.fn<() => void>()}
        onEdit={vi.fn<() => void>()}
        onApprove={vi.fn<() => void>()}
        onSend={vi.fn<() => void>()}
        onRerunAI={vi.fn<() => void>()}
        onResolve={onResolve}
      />,
    )
    expect(screen.getByText('Anonymous')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /accept/i }))
    expect(onResolve).toHaveBeenCalledWith('appeal-1', 'accept')
  })
})
