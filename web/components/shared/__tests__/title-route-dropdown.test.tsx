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
  // Asserts resolved Tailwind utility classes directly because jsdom has no CSS layout engine;
  // these classes override Button's inherited whitespace-nowrap so long headings wrap at 390px.
  it('allows long heading labels to wrap without horizontal overflow', () => {
    render(
      <TitleRouteDropdown
        label={LONG_TITLE}
        items={ITEMS}
        dataPw='bookmark-title-dropdown-trigger'
      />,
    )

    const trigger = screen.getByRole('button', { name: LONG_TITLE })
    expect(trigger).toHaveAttribute('data-pw', 'bookmark-title-dropdown-trigger')
    expect(trigger).not.toHaveClass('whitespace-nowrap')
    expect(trigger).toHaveClass(
      'whitespace-normal',
      'text-left',
      'justify-start',
      'min-w-0',
      'max-w-full',
    )

    const labelSpan = screen.getByText(LONG_TITLE)
    expect(labelSpan).toHaveClass('min-w-0', 'break-words')

    const chevron = trigger.querySelector('svg')
    expect(chevron).not.toBeNull()
    expect(chevron).toHaveClass('shrink-0')
  })

  it('merges custom className while preserving wrapping behavior', () => {
    render(
      <TitleRouteDropdown
        label={LONG_TITLE}
        items={ITEMS}
        className='tracking-tight'
      />,
    )

    const trigger = screen.getByRole('button', { name: LONG_TITLE })
    expect(trigger).toHaveAttribute('data-pw', 'feed-title-dropdown-trigger')
    expect(trigger).toHaveClass('tracking-tight', 'whitespace-normal', 'max-w-full')
    expect(trigger).not.toHaveClass('whitespace-nowrap')
  })

  it('opens the route menu with wrapped items and marks the active route', () => {
    render(
      <TitleRouteDropdown
        label={LONG_TITLE}
        items={ITEMS}
      />,
    )

    const trigger = screen.getByRole('button', { name: LONG_TITLE })
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })

    const menu = screen.getByRole('menu')
    expect(menu).toHaveClass('max-w-[calc(100vw-2rem)]')

    const activeLink = screen.getByRole('menuitem', { name: LONG_TITLE })
    expect(activeLink).toHaveAttribute('href', '/my/podcast-episodes/viewed')
    expect(activeLink).toHaveAttribute('aria-current', 'page')
    expect(activeLink).toHaveClass('whitespace-normal', 'font-semibold')

    const inactiveLink = screen.getByRole('menuitem', { name: 'My Recently Viewed Channels' })
    expect(inactiveLink).toHaveAttribute('href', '/my/channels/viewed')
    expect(inactiveLink).not.toHaveAttribute('aria-current')
  })
})
