import type { Metadata } from 'next'
import Link from 'next/link'
import { EXPLORE_INDEX_PATH } from '@ts-shared/route-classification'
import { EXPLORE_GROUPS } from '@ts-shared/route-classification/explore-index'
import { PageWithAside } from '@/components/page-with-aside'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createPageMetadata } from '@/lib/seo/metadata'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getTranslations(), getResolvedUiLocale()])
  return createPageMetadata({
    title: t('shared.articleLanding.index.title'),
    description: t('shared.articleLanding.index.description'),
    path: EXPLORE_INDEX_PATH,
    contentLanguage: locale,
  })
}

export default async function ExplorePage() {
  const [t, user] = await Promise.all([getTranslations(), getCurrentUser()])
  const title = t('shared.articleLanding.index.title')
  const breadcrumbs = buildBreadcrumbsForPath(EXPLORE_INDEX_PATH, {
    isAuthenticated: !!user,
    userRoles: user?.roles,
    tail: [{ name: title, path: EXPLORE_INDEX_PATH }],
  })

  return (
    <PageWithAside>
      <div className='max-w-4xl space-y-8 pb-10'>
        <Breadcrumbs items={breadcrumbs} />
        <header className='space-y-3'>
          <h1 className='text-3xl font-semibold tracking-tight sm:text-5xl'>{title}</h1>
          <p className='max-w-prose text-lg text-muted-foreground'>
            {t('shared.articleLanding.index.description')}
          </p>
        </header>
        {EXPLORE_GROUPS.map(({ heading, pages }) => (
          <section
            key={heading}
            className='space-y-3'
          >
            <h2 className='text-xl font-semibold'>{t(heading)}</h2>
            <ul className='grid gap-3 sm:grid-cols-2'>
              {pages.map(({ href, title: pageTitle, description }) => (
                <li
                  key={href}
                  className='space-y-1 rounded-xl border border-border p-4'
                >
                  <Link
                    className='font-medium text-primary underline-offset-4 hover:underline'
                    href={href}
                    prefetch={false}
                  >
                    {t(pageTitle)}
                  </Link>
                  <p className='text-sm text-muted-foreground'>{t(description)}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PageWithAside>
  )
}
