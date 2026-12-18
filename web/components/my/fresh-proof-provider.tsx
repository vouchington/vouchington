'use client'

import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import {
  createFreshProofStore,
  setActiveFreshProofStore,
  type FreshProofStore,
} from '@/lib/auth/fresh-proof-store'

const FreshProofContext = createContext<FreshProofStore | null>(null)

/** Shares one unused confirmation proof across the settings sections beneath it. */
export function FreshProofProvider({ children }: { children: ReactNode }) {
  const store = useMemo(() => createFreshProofStore(), [])
  useEffect(() => {
    setActiveFreshProofStore(store)
    return () => {
      store.clear()
      setActiveFreshProofStore(null)
    }
  }, [store])
  return <FreshProofContext.Provider value={store}>{children}</FreshProofContext.Provider>
}

// oxlint-disable-next-line react/only-export-components -- hook colocated with its context
export function useFreshProofStore(): FreshProofStore | null {
  return useContext(FreshProofContext)
}
