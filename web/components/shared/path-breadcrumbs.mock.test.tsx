import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'

vi.mock<typeof import('next/navigation')>(import('next/navigation'), () => navMockModule)

import { PathBreadcrumbs } from './path-breadcrumbs'

const nav = createNavMock()

describe('PathBreadcrumbs', () => {
  beforeEach(() => {
    nav.reset()
  })

  it('shows the parents as links and the page itself last', () => {
    nav.setPathname('/copyright/notices/notice-1/appeal')
    render(
      <PathBreadcrumbs
        title='Appeal'
        parents={[{ name: 'Notice', path: '/copyright/notices/notice-1' }]}
      />,
    )

    expect(screen.getByRole('link', { name: 'Notice' })).toHaveAttribute(
      'href',
      '/copyright/notices/notice-1',
    )
    expect(screen.getByText('Appeal')).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('link', { name: 'Appeal' })).toBeNull()
  })

  it('starts at Home on the page a section opens on', () => {
    nav.setPathname('/copyright')
    render(<PathBreadcrumbs title='Copyright policy' />)

    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toContain('/')
    expect(screen.getByText('Copyright policy')).toHaveAttribute('aria-current', 'page')
  })
})
