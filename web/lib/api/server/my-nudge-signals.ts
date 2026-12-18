import { cache } from 'react'
import { serverApi } from './instance'
import type { MyNudgeSignals } from '@/types/my'

// The feed's three nudge cards share this one request per render.
export const getMyNudgeSignals = cache(async (): Promise<MyNudgeSignals> =>
  serverApi.get<MyNudgeSignals>('/api/v1/my/nudge-signals'),
)
