import { Skeleton } from '@/components/ui/skeleton'

export function DomainListRows() {
  return (
    <div className='space-y-4'>
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className='space-y-2 rounded-md border bg-card p-4'
        >
          <Skeleton className='h-6 w-1/2' />
          <Skeleton className='h-4 w-48' />
        </div>
      ))}
    </div>
  )
}
