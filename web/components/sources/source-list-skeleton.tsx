import { Skeleton } from '@/components/ui/skeleton'

export function SourceListRows() {
  return (
    <div className='space-y-4'>
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          className='space-y-2 rounded-md border bg-card p-4'
        >
          <Skeleton className='h-6 w-2/3' />
          <Skeleton className='h-4 w-40' />
        </div>
      ))}
    </div>
  )
}
