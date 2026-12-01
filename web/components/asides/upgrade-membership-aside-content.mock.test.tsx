import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const pathnameMock = vi.hoisted(() => vi.fn<() => string>())

vi.mock(import('next/navigation'), () => ({
  usePathname: pathnameMock,
}))

import { UpgradeMembershipAsideContent } from './upgrade-membership-aside-content'

describe('UpgradeMembershipAsideContent', () => {
  it('renders the upgrade call-to-action on ordinary pages', () => {
    pathnameMock.mockReturnValue('/my/membership')
    render(<UpgradeMembershipAsideContent />)
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
  })

  it('renders nothing on the moderation transparency page, whose plan gate already links to plans', () => {
    pathnameMock.mockReturnValue('/moderation-transparency')
    render(<UpgradeMembershipAsideContent />)
    expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull()
  })
})
