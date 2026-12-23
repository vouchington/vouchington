import type { Metadata } from 'next'
import Link from 'next/link'
import { ARTICLE_LANDING_SLUGS, articleLandingPath } from '@ts-shared/route-classification'
import { ARTICLE_LANDING_TITLE_KEYS } from '@ts-shared/route-classification/article-landing-titles'
import { PostListPage } from '@/components/posts/post-list-page'
import { postRouteConfigs } from '@/lib/route-configs'
import { createPageMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createPageMetadata({
    title: t(postRouteConfigs.articles.title),
    description: t(postRouteConfigs.articles.description),
    path: '/articles',
  })
}

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export const dynamic = 'force-dynamic'

export default async function ArticlesPage({ searchParams }: PageProps) {
  const t = await getTranslations()
  const guides = (
    <section className='space-y-2 rounded-lg border border-border p-4'>
      <h2 className='font-semibold'>{t('shared.articleLanding.shared.guides')}</h2>
      <ul className='flex flex-wrap gap-x-4 gap-y-2 text-sm'>
        {ARTICLE_LANDING_SLUGS.map(slug => (
          <li key={slug}>
            <Link
              className='text-primary underline-offset-4 hover:underline'
              href={articleLandingPath(slug)}
              prefetch={false}
            >
              {t(ARTICLE_LANDING_TITLE_KEYS[slug])}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
  return (
    <PostListPage
      config={postRouteConfigs.articles}
      searchParams={searchParams}
      beforePosts={guides}
    />
  )
}
