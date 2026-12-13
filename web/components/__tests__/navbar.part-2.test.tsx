import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  mockPathname,
  mockPush,
  navbarUnderTest,
  setNavbarUser,
  testUser,
} from '@/test-helpers/components/navbar.mock-support'

import { flushPendingDynamicImports } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { logout } from '@/lib/auth/logout'
import { toProfileMenuUser } from '@/lib/auth/client-auth-user'
import { Navbar } from '@/components/navbar'

import { toast } from 'sonner'

describe('Navbar user dropdown', () => {
  beforeEach(() => {
    setNavbarUser(testUser)
    mockPathname.mockReturnValue('/')
  })

  it('navigates authenticated users to preferences with Cmd+.', () => {
    mockPush.mockReset()
    render(navbarUnderTest())

    fireEvent.keyDown(window, { key: '.', metaKey: true })

    expect(mockPush).toHaveBeenCalledWith('/my/preferences')
  })

  it('does not navigate unauthenticated users to preferences with Cmd+.', () => {
    setNavbarUser(null)
    mockPush.mockReset()
    render(navbarUnderTest())

    fireEvent.keyDown(window, { key: '.', metaKey: true })

    expect(mockPush).not.toHaveBeenCalled()
  })

  it('shows the signed-in profile and inbox controls', async () => {
    render(navbarUnderTest())
    expect(await screen.findByRole('button', { name: /testuser Sign out/ })).toBeInTheDocument()
    expect(await screen.findByTestId('inbox-button')).toBeInTheDocument()
  })

  it('does not show dropdown for unauthenticated users', async () => {
    setNavbarUser(null)
    render(navbarUnderTest())
    await act(flushPendingDynamicImports)
    expect(screen.queryByRole('button', { name: /Sign out/ })).toBeNull()
  })

  it('opens the write dialog from the authenticated write control', async () => {
    render(navbarUnderTest())

    await act(flushPendingDynamicImports)
    expect(screen.queryByTestId('write-dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Write' }))

    expect(await screen.findByTestId('write-dialog')).toHaveAttribute('data-open', 'true')
  })

  it('omits the Sign In control on the login page', () => {
    setNavbarUser(null)
    mockPathname.mockReturnValue('/login')

    render(navbarUnderTest())

    expect(screen.queryByRole('link', { name: 'Sign In' })).toBeNull()
    expect(screen.queryByText('Sign In')).toBeNull()
  })

  it('links unauthenticated users to login away from the login page', () => {
    setNavbarUser(null)
    mockPathname.mockReturnValue('/')

    render(navbarUnderTest())

    expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/login')
  })

  it('shows a toast when logout fails', async () => {
    vi.mocked(logout).mockRejectedValueOnce(new Error('Failed from API'))

    render(navbarUnderTest())

    fireEvent.click(await screen.findByRole('button', { name: /Sign out/ }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to log out')
    })
  })

  it('uses a provided sign-out callback without calling logout', async () => {
    vi.mocked(logout).mockClear()
    const onLoggedOut = vi.fn<() => void>()
    render(
      <Navbar
        onLoggedOut={onLoggedOut}
        profileMenuUser={toProfileMenuUser(testUser)}
      />,
    )

    fireEvent.click(await screen.findByRole('button', { name: /Sign out/ }))

    expect(onLoggedOut).toHaveBeenCalledOnce()
    expect(logout).not.toHaveBeenCalled()
  })
})
