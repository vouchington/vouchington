import type { Metadata } from 'next'
import Link from 'next/link'
import { EXPERIENCE_LANDING_SLUGS, experienceLandingPath } from '@ts-shared/route-classification'
import { PostListPage } from '@/components/posts/post-list-page'
import { postRouteConfigs } from '@/lib/route-configs'
import { createPageMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { experienceLandingTitleKey } from '@ts-shared/route-classification/experience-landing-titles'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createPageMetadata({
    title: t(postRouteConfigs['experiences'].title),
    description: t(postRouteConfigs['experiences'].description),
    path: '/experiences',
  })
}

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export const dynamic = 'force-dynamic'

export default async function ExperiencesPage({ searchParams }: PageProps) {
  const t = await getTranslations()
  const guides = (
    <section className='space-y-2 rounded-lg border border-border p-4'>
      <h2 className='font-semibold'>{t('shared.experienceLanding.shared.guides')}</h2>
      <ul className='flex flex-wrap gap-x-4 gap-y-2 text-sm'>
        {EXPERIENCE_LANDING_SLUGS.map(slug => (
          <li key={slug}>
            <Link
              className='text-primary underline-offset-4 hover:underline'
              href={experienceLandingPath(slug)}
              prefetch={false}
            >
              {t(experienceLandingTitleKey(slug))}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
  return (
    <PostListPage
      config={postRouteConfigs['experiences']}
      searchParams={searchParams}
      beforePosts={guides}
    />
  )
}
