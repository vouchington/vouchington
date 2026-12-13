import { cache } from 'react'
import { returnNullForMissingEntity } from '@vouchington/api-client'
import { serverApi } from './instance'
import type { Workspace } from '@/types/evals'
export const getEvalWorkspace = cache(async (communityId?: string) =>
  returnNullForMissingEntity(
    serverApi.get<Workspace>('/api/v1/evals', { searchParams: { communityId } }),
  ),
)

export const getMyEvalKeys = cache(async () =>
  serverApi.get<{ results: Workspace['keys'] }>('/api/v1/my/eval-provider-keys'),
)
