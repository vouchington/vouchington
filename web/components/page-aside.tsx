import type { ReactNode } from 'react'

export function PageAside({ children }: { children?: ReactNode }) {
  if (!children) return null
  return children
}
