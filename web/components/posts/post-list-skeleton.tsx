import { Skeleton } from '@/components/ui/skeleton'

export function PostListRows() {
  return (
    <div className='space-y-4'>
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton
          key={i}
          className='h-24 w-full'
        />
      ))}
    </div>
  )
}
