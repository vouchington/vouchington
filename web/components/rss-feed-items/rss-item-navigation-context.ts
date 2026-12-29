import { createContext, useContext } from 'react'
export const Navigation = createContext<{
  push: (url: string, method?: 'key' | 'button') => void
  error?: string
} | null>(null)

export function useRssItemNavigation() {
  const navigation = useContext(Navigation)
  if (!navigation) throw new Error('RSS item navigation provider missing')
  return navigation
}
