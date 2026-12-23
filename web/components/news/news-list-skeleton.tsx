import { Skeleton } from '@/components/ui/skeleton'

export function NewsListRows() {
  return (
    <div className='space-y-4'>
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          className='flex items-start gap-3'
        >
          <Skeleton className='h-20 w-32 shrink-0' />
          <div className='flex-1 space-y-2'>
            <Skeleton className='h-4 w-full' />
            <Skeleton className='h-4 w-5/6' />
            <Skeleton className='h-3 w-24' />
          </div>
        </div>
      ))}
    </div>
  )
}
