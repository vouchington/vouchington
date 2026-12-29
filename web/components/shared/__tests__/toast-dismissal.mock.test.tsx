import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppealDialog } from '@/components/appeals/appeal-dialog'
import { DisputeReviewDialog } from '@/components/disputes/dispute-review-dialog'
import { UserModNotesControl } from '@/components/moderation/user-mod-notes-cell'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/lib/preferences/theme-context'
import { makeContext } from '@/test-helpers/components/moderation/mod-note-fixtures'

vi.mock(import('@/components/shared/turnstile-field'), () => ({ TurnstileField: () => null }))
vi.mock(import('@/lib/api/client/users'), () => ({
  getUserModerationContext: async () => ({
    context: makeContext(),
    notes: [],
    page_info: { has_next_page: false },
  }),
}))

describe('Sign in over a draft', () => {
  afterEach(() => {
    toast.dismiss()
  })

  it.each(['appeal', 'dispute', 'notes'])('keeps the %s open without asking', async kind => {
    const change = vi.fn<(open: boolean) => void>()
    render(
      <ThemeProvider>
        <Toaster />
        {kind === 'appeal' && <AppealDialog warningId='warning' />}
        {kind === 'dispute' && (
          <DisputeReviewDialog
            open
            onOpenChange={change}
            postId='post'
            topicId='topic'
          />
        )}
        {kind === 'notes' && <UserModNotesControl targetUserId='user' />}
      </ThemeProvider>,
    )
    if (kind !== 'dispute')
      fireEvent.click(
        screen.getByRole('button', {
          name: kind === 'notes' ? 'View moderator notes' : 'File an appeal',
        }),
      )
    const field = await screen.findByRole('textbox')
    fireEvent.change(field, { target: { value: 'unfinished' } })
    toast.error('Signed out', {
      dismissible: false,
      action: (
        <a
          href='/login'
          target='_blank'
          rel='noreferrer'
        >
          Sign in
        </a>
      ),
    })
    const link = await screen.findByText('Sign in')
    await act(async () => {
      fireEvent.pointerDown(link, { button: 0, pointerType: 'mouse' })
      fireEvent.click(link)
    })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('textbox')).toHaveValue('unfinished')
    expect(change).not.toHaveBeenCalled()
  })
})
