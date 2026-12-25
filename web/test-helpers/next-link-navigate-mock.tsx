import type { ComponentProps } from 'react'

type LinkModule = typeof import('next/link')

/**
 * Pass to `vi.mock(import('next/link'), () => nextLinkNavigateMockModule)`. Without an app router,
 * next/link never calls `onNavigate`, which it does for a plain click.
 */
export const nextLinkNavigateMockModule = {
  default: (({ href, onNavigate, children }: ComponentProps<LinkModule['default']>) => (
    <a
      href={typeof href === 'string' ? href : (href.pathname ?? '')}
      onClick={event => {
        event.preventDefault()
        onNavigate?.({ preventDefault: () => {} })
      }}
    >
      {children}
    </a>
  )) as unknown as LinkModule['default'],
} as unknown as LinkModule
