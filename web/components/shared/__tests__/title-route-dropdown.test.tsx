import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TitleRouteDropdown } from '../title-route-dropdown'

const LONG_TITLE = 'My Recently Viewed Podcast Episodes'
const ITEMS = [
  { label: 'My Recently Viewed Channels', href: '/my/channels/viewed' },
  { label: LONG_TITLE, href: '/my/podcast-episodes/viewed', active: true },
  { label: 'My Recently Viewed News Sources', href: '/my/news-sources/viewed' },
]

describe('TitleRouteDropdown', () => {
  it('uses the default data-pw unless one is given', () => {
    const { rerender } = render(
      <TitleRouteDropdown
        label={LONG_TITLE}
        items={ITEMS}
      />,
    )
    expect(screen.getByRole('button', { name: LONG_TITLE })).toHaveAttribute(
      'data-pw',
      'feed-title-dropdown-trigger',
    )

    rerender(
      <TitleRouteDropdown
        label={LONG_TITLE}
        items={ITEMS}
        dataPw='bookmark-title-dropdown-trigger'
      />,
    )
    expect(screen.getByRole('button', { name: LONG_TITLE })).toHaveAttribute(
      'data-pw',
      'bookmark-title-dropdown-trigger',
    )
  })

  it('opens the route menu and marks the active route', () => {
    render(
      <TitleRouteDropdown
        label={LONG_TITLE}
        items={ITEMS}
      />,
    )

    fireEvent.pointerDown(screen.getByRole('button', { name: LONG_TITLE }), {
      button: 0,
      ctrlKey: false,
    })

    const activeLink = screen.getByRole('menuitem', { name: LONG_TITLE })
    expect(activeLink).toHaveAttribute('href', '/my/podcast-episodes/viewed')
    expect(activeLink).toHaveAttribute('aria-current', 'page')

    const inactiveLink = screen.getByRole('menuitem', { name: 'My Recently Viewed Channels' })
    expect(inactiveLink).toHaveAttribute('href', '/my/channels/viewed')
    expect(inactiveLink).not.toHaveAttribute('aria-current')
  })
})
