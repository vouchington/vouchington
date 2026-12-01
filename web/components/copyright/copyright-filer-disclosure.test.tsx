import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { toClientAuthUser } from '@/lib/auth/client-auth-user'
import type { User } from '@/types/user'
import { CopyrightFilerDisclosure } from './copyright-filer-disclosure'

describe('CopyrightFilerDisclosure', () => {
  it('links to the signed-in filer username path when projected through toClientAuthUser', () => {
    const user: User = {
      id: '019f0000-0000-7000-8000-000000000099',
      username: 'alice-filer',
      roles: ['user'],
      account_type: null,
      email_address: 'alice@example.test',
    }

    render(<CopyrightFilerDisclosure currentUser={toClientAuthUser(user)} />)

    const link = screen.getByRole('link', { name: 'profile' })
    expect(link).toHaveAttribute('href', '/user/alice-filer')
    expect(link.getAttribute('href')).not.toContain(user.id)
  })

  it('falls back to the user id when the signed-in user has no username', () => {
    const user: User = {
      id: '019f0000-0000-7000-8000-000000000099',
      username: '   ',
      roles: ['user'],
      account_type: null,
    }

    render(<CopyrightFilerDisclosure currentUser={toClientAuthUser(user)} />)

    expect(screen.getByRole('link', { name: 'profile' })).toHaveAttribute(
      'href',
      '/user/019f0000-0000-7000-8000-000000000099',
    )
  })
})
