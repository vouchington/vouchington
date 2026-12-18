'use client'

import { createContext } from 'react'
import type { ContentLimitsResponse } from '@/lib/content-limits'

export const ContentLimitsContext = createContext<ContentLimitsResponse | null>(null)
