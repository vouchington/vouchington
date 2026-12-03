import type { ComponentPropsWithoutRef } from 'react'

type MockNextLinkProps = Omit<ComponentPropsWithoutRef<'a'>, 'href'> & {
  href: string
  prefetch?: boolean
}

export function MockNextLink({ href, children, prefetch: _prefetch, ...props }: MockNextLinkProps) {
  return (
    <a
      href={href}
      {...props}
    >
      {children}
    </a>
  )
}
