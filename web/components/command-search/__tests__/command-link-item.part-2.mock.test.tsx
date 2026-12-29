import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { Command, CommandList } from '@/components/ui/command'
import { CommandLinkItem } from '../command-link-item'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        href,
        children,
        prefetch: _prefetch,
        ...props
      }: {
        href: string
        children: React.ReactNode
        prefetch?: boolean
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

describe('CommandLinkItem authored language', () => {
  it('renders a display fallback without authored language attributes', () => {
    render(
      <Command shouldFilter={false}>
        <CommandList>
          <CommandLinkItem
            href='/discussion/post-1'
            external={false}
            label={{
              kind: 'post-content',
              content: {
                text: null,
                declared_language: 'ar',
                lingua_rs_detected_language: 'en',
              },
              fallback: 'Untitled Post',
            }}
            sublabel='Discussion'
            onOpenChange={vi.fn<(open: boolean) => void>()}
            pushRoute={vi.fn<(href: string) => void>()}
          />
        </CommandList>
      </Command>,
    )

    expect(screen.getByText('Untitled Post')).not.toHaveAttribute('lang')
    expect(screen.getByText('Untitled Post')).not.toHaveAttribute('dir')
  })

  it('marks an RSS item title with its detected language and leaves the fallback unmarked', () => {
    const { rerender } = render(
      <Command shouldFilter={false}>
        <CommandList>
          <CommandLinkItem
            href='https://example.com/article'
            external
            label={{
              kind: 'rss-item-title',
              itemId: 'item-1',
              title: 'عنوان',
              detectedLanguage: 'ar',
              fallback: 'Untitled',
            }}
            sublabel='Daily Feed'
            onOpenChange={vi.fn<(open: boolean) => void>()}
          />
        </CommandList>
      </Command>,
    )

    const title = screen.getByText('عنوان')
    expect(title).toHaveAttribute('lang', 'ar')
    expect(title).toHaveAttribute('dir', 'rtl')

    rerender(
      <Command shouldFilter={false}>
        <CommandList>
          <CommandLinkItem
            href='https://example.com/article'
            external
            label={{
              kind: 'rss-item-title',
              itemId: 'item-1',
              title: null,
              detectedLanguage: 'ar',
              fallback: 'Untitled',
            }}
            sublabel='Daily Feed'
            onOpenChange={vi.fn<(open: boolean) => void>()}
          />
        </CommandList>
      </Command>,
    )

    const fallback = screen.getByText('Untitled')
    expect(fallback).not.toHaveAttribute('lang')
    expect(fallback).not.toHaveAttribute('dir')
  })
})

describe('CommandLinkItem keyboard navigation', () => {
  it.each([false, true])('reaches every result that shares its text (external: %s)', external => {
    const pushRoute = vi.fn<(href: string) => void>()
    render(
      <Command shouldFilter={false}>
        <CommandList>
          {['https://example.com/1', 'https://example.com/2', 'https://example.com/3'].map(href => (
            <CommandLinkItem
              key={href}
              href={href}
              external={external}
              label={{ kind: 'ui-text', text: 'Favorites' }}
              sublabel='List'
              onOpenChange={vi.fn<(open: boolean) => void>()}
              pushRoute={pushRoute}
            />
          ))}
        </CommandList>
      </Command>,
    )
    const selected = () =>
      screen.getAllByRole('option').map(option => option.getAttribute('aria-selected') === 'true')
    const list = screen.getByRole('listbox')

    expect(selected()).toEqual([true, false, false])
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(selected()).toEqual([false, true, false])
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(selected()).toEqual([false, false, true])

    fireEvent.keyDown(list, { key: 'Enter' })
    expect(pushRoute.mock.calls).toEqual(external ? [] : [['https://example.com/3']])
  })
})
