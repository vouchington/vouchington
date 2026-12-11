import Link from 'next/link'
import dynamic from 'next/dynamic'
import type { Translator } from '@ts-shared/ui-messages'
import type { Post } from '@/types/posts'
import { ExperienceSeriesLinks } from './experience-series-links'

// ast-grep-ignore: no-dynamic-server-components -- the authenticated controls are a client component.
const ExperienceSeriesActions = dynamic(() =>
  import('./experience-series-actions').then(module => module.ExperienceSeriesActions),
)

export function ExperienceSeriesPanel({ post, t }: { post: Post; t: Translator }) {
  return (
    <>
      {post.can_add_experience_follow_up && (
        <Link
          className='text-sm font-medium underline underline-offset-2'
          href={{
            pathname: '/experiences/create',
            query: { follow_up_to: post.slug ?? post.id },
          }}
          data-pw='experience-add-follow-up'
        >
          {t('shared.experienceSeries.addFollowUp')}
        </Link>
      )}
      {post.can_follow_experience_series && <ExperienceSeriesActions postId={post.id} />}
      {post.experience_series_neighbors && (
        <div className='grid gap-4 sm:grid-cols-2'>
          <ExperienceSeriesLinks
            label={t('shared.experienceSeries.previous')}
            untitled={t('shared.experienceSeries.untitled')}
            members={post.experience_series_neighbors.previous}
          />
          <ExperienceSeriesLinks
            label={t('shared.experienceSeries.next')}
            untitled={t('shared.experienceSeries.untitled')}
            members={post.experience_series_neighbors.next}
          />
        </div>
      )}
    </>
  )
}
