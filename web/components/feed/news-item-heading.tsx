import type { ReactNode } from 'react'

export function NewsItemHeading({
  children,
  reserveActionSpace,
}: {
  children: ReactNode
  reserveActionSpace: boolean
}) {
  return <div className={reserveActionSpace ? 'space-y-1 pr-12' : 'space-y-1'}>{children}</div>
}
