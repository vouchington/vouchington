import { cache } from 'react'
import { serverApi } from './instance'
import type { MyNudgeSignals, MyNudgeSignalsResponseBody } from '@/types/my'

// The feed's three nudge cards share this one request per render.
export const getMyNudgeSignals = cache(async (): Promise<MyNudgeSignals> => {
  const body = await serverApi.get<MyNudgeSignalsResponseBody>('/api/v1/my/nudge-signals')
  return body.nudge_signals
})
