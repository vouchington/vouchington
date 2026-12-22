import { Skeleton } from '@/components/ui/skeleton'

export function PostCommentsSkeleton() {
  return (
    <div
      aria-hidden='true'
      className='space-y-4'
    >
      <div className='flex justify-between'>
        <Skeleton className='h-7 w-28' />
        <Skeleton className='h-11 w-24 sm:h-9' />
      </div>
      <Skeleton className='h-32 w-full' />
      <Skeleton className='h-4 w-40' />
      <Skeleton className='h-5 w-3/4' />
      <Skeleton className='h-9 w-48' />
    </div>
  )
}
