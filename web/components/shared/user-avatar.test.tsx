import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { UserAvatar } from './user-avatar'

describe('UserAvatar', () => {
  it('renders fallback initials with data-pw', () => {
    const { container } = render(<UserAvatar username='alex' />)

    expect(container.querySelector('[data-pw="user-avatar"]')).not.toBeNull()
    expect(screen.getByText('AL')).toBeInTheDocument()
  })

  it.each([null, undefined, '   '])(
    'renders generic fallback icon when username is %j',
    username => {
      const { container } = render(<UserAvatar username={username} />)

      const avatar = container.querySelector('[data-pw="user-avatar"]')
      expect(avatar).not.toBeNull()
      expect(avatar?.textContent).toBe('')
      expect(avatar?.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    },
  )
})
