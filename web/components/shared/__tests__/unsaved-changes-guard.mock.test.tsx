import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UnsavedChangesGuard } from '../unsaved-changes-guard'

vi.mock(import('next/navigation'), () => navMockModule)
const nav = createNavMock()

describe('UnsavedChangesGuard', () => {
  beforeEach(() => nav.reset())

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
