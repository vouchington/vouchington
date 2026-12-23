import { Skeleton } from '@/components/ui/skeleton'

export function TopicListRows() {
  return (
    <div
      className='space-y-4'
      data-pw='topic-list-rows-skeleton'
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          className='flex items-center gap-3'
        >
          <Skeleton className='h-10 w-10 rounded-full' />
          <div className='flex-1 space-y-2'>
            <Skeleton className='h-4 w-40' />
            <Skeleton className='h-3 w-full' />
          </div>
        </div>
      ))}
    </div>
  )
}
