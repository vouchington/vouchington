import { render, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { PostDetailOverflowMenu } from '../post-detail-overflow-menu'

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({ currentUser: { id: 'viewer', roles: [] }, isAuthenticated: true }),
    }) as unknown as typeof import('@/lib/auth/context'),
)

describe('PostDetailOverflowMenu hydration', () => {
  it('keeps More actions disabled until the menu hydrates', () => {
    const menu = (
      <PostDetailOverflowMenu
        post={{
          id: 'post',
          title: 'Discussion',
          post_type: 'discussion',
          created_by_id: 'author',
          archived_at: null,
          privacy: 'public',
          broadcast: 'everyone',
          clearance_status: 'approved',
          community_id: null,
        }}
      />
    )
    const container = document.createElement('div')
    container.innerHTML = renderToString(menu)
    const trigger = () => within(container).getByRole('button', { name: 'More actions' })
    expect(trigger()).toBeDisabled()
    render(menu, { container, hydrate: true })
    expect(trigger()).toBeEnabled()
  })
})
