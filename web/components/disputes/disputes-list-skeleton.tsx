import { Skeleton } from '@/components/ui/skeleton'

export function DisputesListSkeleton() {
  return (
    <div className='space-y-4'>
      <Skeleton className='h-5 w-48' />
      <div className='mt-4 space-y-2'>
        <Skeleton className='h-8 w-56' />
        <Skeleton className='h-4 w-96 max-w-full' />
      </div>
      <div className='space-y-2 rounded-lg bg-card p-4 shadow-sm dark:shadow-none'>
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className='flex items-center gap-4 py-2'
          >
            <Skeleton className='h-4 w-24' />
            <Skeleton className='h-4 w-1/3' />
            <Skeleton className='h-4 w-1/4' />
            <Skeleton className='h-5 w-16' />
          </div>
        ))}
      </div>
    </div>
  )
}
