import { lazy, Suspense } from 'react'
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SignedInActions } from './signed-in-actions'

describe('SignedInActions', () => {
  it.each([
    ['Inbox', '/my/notifications', 'Profile'],
    ['Profile', '/my/profile', 'Inbox'],
  ])(
    'keeps the page and sibling controls mounted when the %s import rejects',
    async (name, href, sibling) => {
      const chunk = Promise.withResolvers<{ default: () => null }>()
      const Failed = lazy(() => chunk.promise)
      const failed = (
        <Suspense fallback={null}>
          <Failed />
        </Suspense>
      )
      await act(async () => {
        render(
          <>
            <SignedInActions
              inbox={name === 'Inbox' ? failed : <button type='button'>Inbox</button>}
              profile={name === 'Profile' ? failed : <button type='button'>Profile</button>}
            >
              <button type='button'>Write</button>
            </SignedInActions>
            <main />
          </>,
          { onCaughtError: () => undefined },
        )
      })
      const page = screen.getByRole('main')
      const other = screen.getByRole('button', { name: sibling })
      await act(async () => {
        chunk.reject(new Error('Chunk failed to load'))
      })
      expect(await screen.findByRole('link', { name })).toHaveAttribute('href', href)
      expect(screen.getByRole('main')).toBe(page)
      expect(screen.getByRole('button', { name: sibling })).toBe(other)
      expect(screen.getByRole('button', { name: 'Write' })).toBeVisible()
    },
  )
})
