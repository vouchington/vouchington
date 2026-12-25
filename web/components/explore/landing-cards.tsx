import Link from 'next/link'
import { PostContentText, type PostContentTextValue } from '@/components/posts/post-content-text'
import { TimeAgo } from '@/components/shared/time-ago'
import { Skeleton } from '@/components/ui/skeleton'

export interface LandingCard {
  id: string
  href: string
  title: string
  /** For a post: the language it was written in, so its title is read out correctly. */
  language?: Omit<PostContentTextValue, 'text'>
  createdAt?: string
}

export function LandingCardList({ items }: { items: readonly LandingCard[] }) {
  return (
    <ul className='grid gap-3 md:grid-cols-3'>
      {items.map(({ id, href, title, language, createdAt }) => (
        <li
          key={id}
          className='space-y-1 rounded-xl border border-border p-4'
        >
          <Link
            className='font-medium break-words underline-offset-4 hover:underline'
            href={href}
            prefetch={false}
          >
            {language ? (
              <PostContentText
                as='span'
                content={{ ...language, text: title }}
              />
            ) : (
              title
            )}
          </Link>
          {createdAt && (
            <p className='text-sm text-muted-foreground'>
              <TimeAgo date={createdAt} />
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

export function LandingCardsSkeleton() {
  return (
    <div className='space-y-3'>
      <Skeleton className='h-7 w-48' />
      <div className='grid gap-3 md:grid-cols-3'>
        <Skeleton className='h-20' />
        <Skeleton className='h-20' />
        <Skeleton className='h-20' />
      </div>
    </div>
  )
}

/**
 * A few items below a landing page's guide. A member's own read fills a member's cards, so they can
 * include posts that the public cannot see: never cache or share those. With nothing to show, the page
 * goes without.
 */
export function LandingCards({
  heading,
  viewAll,
  items,
}: {
  heading: string
  viewAll: { href: string; label: string }
  items: readonly LandingCard[]
}) {
  if (items.length === 0) return null
  return (
    <section
      className='space-y-3'
      data-pw='landing-cards'
    >
      <h2 className='text-xl font-semibold'>{heading}</h2>
      <LandingCardList items={items} />
      <Link
        className='inline-block py-1 text-sm text-primary underline-offset-4 hover:underline'
        href={viewAll.href}
        prefetch={false}
      >
        {viewAll.label}
      </Link>
    </section>
  )
}
