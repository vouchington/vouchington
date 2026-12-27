'use client'
import { createContext } from 'react'

export const ProfileBlockContext = createContext<{
  userId: string
  blocked: boolean
  setBlocked: (blocked: boolean) => void
} | null>(null)
