import type { MouseEventHandler, ReactNode } from 'react'
import { configure, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EntityMenubarNav } from '../entity-menubar-nav'
import { consumePreservedScrollPosition } from '@/lib/navigation/scroll-preservation'

configure({ testIdAttribute: 'data-pw' })

interface LinkStubProps {
  children: ReactNode
  href: string
  onClick?: MouseEventHandler<HTMLAnchorElement>
  scroll?: boolean
  'data-pw': string
}

function LinkStub({ children, href, onClick, scroll: _scroll, 'data-pw': dataPw }: LinkStubProps) {
  return (
    <a
      href={href}
      onClick={event => {
        event.preventDefault()
        onClick?.(event)
      }}
      data-pw={dataPw}
    >
      {children}
    </a>
  )
}

describe('EntityMenubarNav scroll preservation', () => {
  beforeEach(() => {
    consumePreservedScrollPosition('/__test_reset__')
  })

  it('records preserve intent for opted-in internal links', () => {
    render(
      <EntityMenubarNav
        ariaLabel='Example navigation'
        preserveScrollOnNavigation
        items={[
          {
            key: 'direct',
            content: (
              <LinkStub
                href='/target'
                data-pw='direct-link'
              >
                Direct
              </LinkStub>
            ),
          },
        ]}
      />,
    )

    fireEvent.click(screen.getByText('Direct'))

    expect(consumePreservedScrollPosition('/target')).not.toBeNull()
  })

  it('describes no menu on a direct link after a mouse press', () => {
    render(
      <EntityMenubarNav
        ariaLabel='Example navigation'
        items={[{ key: 'direct', content: <a href='#target'>Direct</a> }]}
      />,
    )

    const link = screen.getByText('Direct')
    fireEvent.pointerDown(link, { button: 0, ctrlKey: false })

    expect(link).toHaveAttribute('data-state', 'open')
    expect(link).not.toHaveAttribute('aria-controls')
    expect(link).not.toHaveAttribute('aria-expanded')
  })

  it('does not record preserve intent when the nav is not opted in', () => {
    render(
      <EntityMenubarNav
        ariaLabel='Settings navigation'
        items={[
          {
            key: 'direct',
            content: (
              <LinkStub
                href='/target'
                data-pw='direct-link'
              >
                Direct
              </LinkStub>
            ),
          },
        ]}
      />,
    )

    fireEvent.click(screen.getByText('Direct'))

    expect(consumePreservedScrollPosition('/target')).toBeNull()
  })

  it('keeps focus from returning to the trigger after a portaled preserve-scroll link', () => {
    render(
      <EntityMenubarNav
        ariaLabel='Example navigation'
        preserveScrollOnNavigation
        items={[
          {
            key: 'dropdown',
            content: <button type='button'>Open</button>,
            dropdownItems: [
              {
                key: 'target',
                content: (
                  <LinkStub
                    href='/target'
                    data-pw='dropdown-link'
                  >
                    Target
                  </LinkStub>
                ),
              },
            ],
          },
        ]}
      />,
    )

    const trigger = screen.getByText('Open')
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    const triggerFocus = vi.spyOn(trigger, 'focus')
    fireEvent.click(screen.getByTestId('dropdown-link'))
    fireEvent.keyDown(document, { key: 'Escape' })

    expect(consumePreservedScrollPosition('/target')).not.toBeNull()
    expect(triggerFocus).not.toHaveBeenCalled()
  })
})

describe('EntityMenubarNav hydration', () => {
  const dropdownItems = [
    {
      key: 'about',
      content: (
        <LinkStub
          href='/about'
          data-pw='about-link'
        >
          About
        </LinkStub>
      ),
    },
  ]
  const items = [
    {
      key: 'settings',
      content: (
        <button
          type='button'
          data-pw='settings-trigger'
        >
          Settings
        </button>
      ),
      dropdownItems,
    },
  ]

  it('renders dropdown triggers disabled before hydration so early clicks wait', () => {
    const html = renderToString(
      <EntityMenubarNav
        ariaLabel='Example navigation'
        items={items}
      />,
    )

    const trigger = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('[data-pw="settings-trigger"]')
    expect(trigger).toHaveProperty('disabled', true)
    expect(trigger?.getAttribute('aria-disabled')).toBe('true')
  })

  it('enables dropdown triggers once hydrated', () => {
    render(
      <EntityMenubarNav
        ariaLabel='Example navigation'
        items={items}
      />,
    )

    const trigger = screen.getByTestId('settings-trigger')
    expect(trigger).toBeEnabled()
    expect(trigger).not.toHaveAttribute('aria-disabled')
  })

  it('sets aria-disabled on non-button dropdown triggers until hydrated', () => {
    const spanItems = [
      {
        key: 'more',
        content: <span data-pw='span-trigger'>More</span>,
        dropdownItems,
      },
    ]

    const html = renderToString(
      <EntityMenubarNav
        ariaLabel='Example navigation'
        items={spanItems}
      />,
    )

    const ssrTrigger = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('[data-pw="span-trigger"]')
    expect(ssrTrigger?.getAttribute('aria-disabled')).toBe('true')

    render(
      <EntityMenubarNav
        ariaLabel='Example navigation'
        items={spanItems}
      />,
    )

    expect(screen.getByTestId('span-trigger')).not.toHaveAttribute('aria-disabled')
  })
})
