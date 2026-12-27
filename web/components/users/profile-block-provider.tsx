'use client'
import { useMemo, useState, type ReactNode } from 'react'
import { ProfileBlockContext } from './profile-block-context'

// The aside already reads the viewer's bookmarks. Keep that state across tab navigation.
export function ProfileBlockProvider({
  userId,
  children,
}: {
  userId: string
  children: ReactNode
}) {
  const [blocked, setBlocked] = useState(false)
  const value = useMemo(() => ({ userId, blocked, setBlocked }), [userId, blocked])
  return <ProfileBlockContext.Provider value={value}>{children}</ProfileBlockContext.Provider>
}
