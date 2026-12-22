import { Skeleton } from '@/components/ui/skeleton'

export function CommunityNavSkeleton() {
  // Match the menubar's 2rem triggers, padding and border.
  return (
    <Skeleton
      aria-hidden
      className='h-[calc(2.25rem+2px)] w-full'
    />
  )
}
