import type { ReactNode } from 'react'
import { act, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { mockLucideReact } from '@/test-helpers/lucide-icons'
import { TitleRouteDropdown } from './title-route-dropdown'

vi.mock(import('lucide-react'), () => mockLucideReact())

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        'aria-current': ariaCurrent,
        'data-pw': dataPw,
        className,
      }: {
        children: ReactNode
        href: string
        'aria-current'?: 'page'
        'data-pw'?: string
        className?: string
      }) => (
        <a
          href={href}
          aria-current={ariaCurrent}
          data-pw={dataPw}
          className={className}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(
  import('@/components/ui/dropdown-menu'),
  () =>
    ({
      DropdownMenu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
      DropdownMenuTrigger: ({
        children,
        disabled,
      }: {
        children?: ReactNode
        asChild?: boolean
        disabled?: boolean
      }) => <fieldset disabled={disabled}>{children}</fieldset>,
      DropdownMenuContent: ({ children }: { children?: ReactNode }) => (
        <div role='menu'>{children}</div>
      ),
      DropdownMenuItem: ({ children }: { children?: ReactNode; asChild?: boolean }) => (
        <div role='menuitem'>{children}</div>
      ),
    }) as unknown as Partial<typeof import('@/components/ui/dropdown-menu')>,
)

const ITEMS = [
  {
    label: 'News Sources',
    href: '/news-sources',
    active: true,
    dataPw: 'browse-route-item-news-sources',
  },
  { label: 'Channels', href: '/channels', dataPw: 'browse-route-item-channels' },
  { label: 'Podcasts', href: '/podcasts', dataPw: 'browse-route-item-podcasts' },
]

describe('TitleRouteDropdown', () => {
  it('keeps its trigger disabled until hydration enables it', async () => {
    const element = (
      <TitleRouteDropdown
        label='News Sources'
        items={ITEMS}
        dataPw='browse-title-dropdown-trigger'
      />
    )

    const container = document.createElement('div')
    container.innerHTML = renderToString(element)
    document.body.append(container)

    try {
      const ssrTrigger = container.querySelector(
        '[data-pw="browse-title-dropdown-trigger"]',
      ) as HTMLButtonElement | null
      expect(ssrTrigger).not.toBeNull()
      expect(ssrTrigger?.matches(':disabled')).toBe(true)

      await act(async () => {
        render(element, { container, hydrate: true })
      })

      expect(screen.getByRole('button', { name: 'News Sources' })).toBeEnabled()
    } finally {
      container.remove()
    }
  })

  it('renders route links and marks the active route with aria-current="page"', () => {
    render(
      <TitleRouteDropdown
        label='News Sources'
        items={ITEMS}
        dataPw='browse-title-dropdown-trigger'
      />,
    )

    const newsSourcesLink = screen.getByRole('link', { name: 'News Sources' })
    expect(newsSourcesLink).toHaveAttribute('aria-current', 'page')
    expect(newsSourcesLink).toHaveAttribute('data-pw', 'browse-route-item-news-sources')
    expect(screen.getByRole('link', { name: 'Channels' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Podcasts' })).toHaveAttribute('href', '/podcasts')
  })
})
