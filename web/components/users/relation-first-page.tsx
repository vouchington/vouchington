import { Suspense, type ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

export const relationFirstPage = { limit: 25 }

export function streamRelationList(list: ReactNode) {
  return <Suspense fallback={<Skeleton className='h-32 w-full' />}>{list}</Suspense>
}
