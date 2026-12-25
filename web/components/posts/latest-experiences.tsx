import Link from 'next/link'
import type { Translator } from '@ts-shared/ui-messages'
import {
  experienceCreateHref,
  experienceListHref,
} from '@ts-shared/route-classification/experience-links'
import { latestExperiencesCopy } from '@ts-shared/route-classification/latest-experiences'
import { LandingCardList } from '@/components/explore/landing-cards'
import { postCards } from '@/components/explore/post-cards'
import { buildLoginHref } from '@/lib/auth/login-url'
import type { PostsResponseBody } from '@/types/api-responses'

export function LatestExperiences({
  data,
  template,
  isAuthenticated,
  t,
}: {
  data: PostsResponseBody
  template: string
  isAuthenticated: boolean
  t: Translator
}) {
  const copy = latestExperiencesCopy(t)
  const createHref = experienceCreateHref(template)

  return (
    <section
      className='space-y-3'
      data-pw='latest-experiences'
    >
      <h2 className='text-xl font-semibold'>{copy.heading}</h2>
      {data.results.length === 0 ? (
        <p className='text-muted-foreground'>
          {copy.empty}{' '}
          <Link
            className='text-primary underline underline-offset-4'
            href={isAuthenticated ? createHref : buildLoginHref({ next: createHref })}
            prefetch={false}
          >
            {copy.shareFirst}
          </Link>
        </p>
      ) : (
        <>
          <LandingCardList
            items={postCards(data, 'experience', t('shared.untitledPost.experience'))}
          />
          <Link
            className='inline-block py-1 text-sm text-primary underline-offset-4 hover:underline'
            href={experienceListHref(template)}
            prefetch={false}
          >
            {copy.viewAll}
          </Link>
        </>
      )}
    </section>
  )
}
