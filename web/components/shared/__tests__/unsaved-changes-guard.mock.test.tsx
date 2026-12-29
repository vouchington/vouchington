import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { fireEvent, screen } from '@testing-library/react'
import { useLayoutEffect, useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UnsavedChangesGuard } from '../unsaved-changes-guard'

vi.mock(import('next/navigation'), () => navMockModule)
const nav = createNavMock()

describe('UnsavedChangesGuard', () => {
  beforeEach(() => nav.reset())

  it('guards a restored draft before passive effects run', () => {
    function Reply() {
      const [draft, setDraft] = useState('')
      // Parent layout effects run after the guard commits but before passive effects.
      useLayoutEffect(() => {
        if (draft) screen.getByText('Topics link').click()
      }, [draft])
      return (
        <>
          <button
            type='button'
            onClick={() => setDraft('Restored reply')}
          >
            Restore draft
          </button>
          <UnsavedChangesGuard dirty={draft !== ''} />
        </>
      )
    }

    renderWithSiteLink(<Reply />)
    fireEvent.click(screen.getByText('Restore draft'))
    expect(screen.getByRole('alertdialog', { name: 'Discard your changes?' })).toBeVisible()
  })

  it('stays on the page or leaves for the clicked link, as chosen', () => {
    renderWithSiteLink(<UnsavedChangesGuard dirty />)
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(nav.push).not.toHaveBeenCalled()
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/topics')
  })

  it('asks once when two forms on the page have changes', () => {
    renderWithSiteLink(
      <>
        <UnsavedChangesGuard dirty />
        <UnsavedChangesGuard dirty />
      </>,
    )
    fireEvent.click(screen.getByText('Topics link'))
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1)
  })
})
