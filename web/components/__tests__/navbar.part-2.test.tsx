import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  mockPathname,
  mockPush,
  navbarUnderTest,
  setNavbarUser,
  testUser,
} from '@/test-helpers/components/navbar.mock-support'

import { fireEvent, render, screen, waitFor } from '@testing-library/react'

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

  it('renders Landing Pages and Referrals links in the dropdown', async () => {
    render(navbarUnderTest())

    const landingPagesLink = await screen.findByRole('link', { name: 'Landing Pages' })
    expect(landingPagesLink).toHaveAttribute('href', '/my/landing-pages')

    const referralsLink = screen.getByText('Referrals').closest('a')
    expect(referralsLink).not.toBeNull()
    expect(referralsLink!.getAttribute('href')).toBe('/my/referrals')
  })

  it('renders Profile, Identity, Preferences links in the dropdown', async () => {
    render(navbarUnderTest())

    expect((await screen.findByText('Profile')).closest('a')?.getAttribute('href')).toBe(
      '/my/profile',
    )
    expect(screen.getByText('Identity').closest('a')?.getAttribute('href')).toBe('/my/identity')
    expect(screen.getByText('Preferences').closest('a')?.getAttribute('href')).toBe(
      '/my/preferences',
    )
  })

  it('does not show dropdown for unauthenticated users', () => {
    setNavbarUser(null)
    render(navbarUnderTest())
    expect(screen.queryByText('Profile')).toBeNull()
  })

  it('opens the write dialog from the authenticated write control', async () => {
    render(navbarUnderTest())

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

    fireEvent.click(await screen.findByText('Sign out'))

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

    fireEvent.click(await screen.findByText('Sign out'))

    expect(onLoggedOut).toHaveBeenCalledOnce()
    expect(logout).not.toHaveBeenCalled()
  })
})
