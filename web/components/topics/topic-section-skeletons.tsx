import { Skeleton } from '@/components/ui/skeleton'

export function TopicRowsSkeleton() {
  return (
    <Skeleton
      aria-hidden
      className='h-40 w-full'
    />
  )
}

export function TopicSummarySkeleton() {
  return <Skeleton className='h-[90px] w-full' />
}

export function SourceFollowSkeleton() {
  return <Skeleton className='h-7 w-56' />
}

export function SourceTabsSkeleton() {
  return <Skeleton className='h-9 w-full' />
}
