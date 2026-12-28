import { act, configure, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProfileMenu } from '../profile-menu'

configure({ testIdAttribute: 'data-pw' })

function renderProfileMenu() {
  render(
    <ProfileMenu
      user={{
        avatarLabel: 'testuser',
        displayLabel: 'testuser',
        href: '/user/testuser',
        profileImageId: null,
      }}
      onLogout={vi.fn<() => void>()}
    />,
  )
  return screen.getByTestId('navbar-profile-menu-button')
}

async function runTooltipTimer() {
  await act(async () => {
    vi.runOnlyPendingTimers()
  })
}

describe('ProfileMenu tooltip', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows on hover', async () => {
    const button = renderProfileMenu()
    fireEvent.pointerMove(button, { pointerType: 'mouse' })
    await runTooltipTimer()
    expect(screen.getByRole('tooltip')).toHaveTextContent('Profile menu')
  })

  it('stays closed when its timer ends after a press opened the menu', async () => {
    const button = renderProfileMenu()
    fireEvent.pointerMove(button, { pointerType: 'mouse' })
    fireEvent.pointerDown(button, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    await runTooltipTimer()
    expect(screen.getByTestId('profile-menu-current-user')).toBeInTheDocument()
    expect(screen.queryByRole('tooltip', { hidden: true })).not.toBeInTheDocument()
  })
})
