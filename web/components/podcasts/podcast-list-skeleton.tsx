import { Skeleton } from '@/components/ui/skeleton'

export function PodcastListRows() {
  return (
    <div className='space-y-4'>
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton
          key={i}
          className='h-28 w-full'
        />
      ))}
    </div>
  )
}
