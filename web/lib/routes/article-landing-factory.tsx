import Link from 'next/link'
import type { Metadata } from 'next'
import {
  articleLandingCopy,
  type ArticleLandingDefinition,
} from '@ts-shared/route-classification/article-landing-copy'
import { articleLandingPath } from '@ts-shared/route-classification'
import { LandingCards } from '@/components/explore/landing-cards'
import { readLandingCards } from '@/components/explore/read-landing-cards'
import { PageWithAside } from '@/components/page-with-aside'
import { LatestExperiences } from '@/components/posts/latest-experiences'
import { readLatestExperiences } from '@/components/posts/read-latest-experiences'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { buildLoginHref } from '@/lib/auth/login-url'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createPageMetadata } from '@/lib/seo/metadata'

/** Builds a static landing route from one page definition, so the route inlines only its own copy. */
export function createArticleLandingPage(landing: ArticleLandingDefinition) {
  const path = articleLandingPath(landing.slug)

  async function generateMetadata(): Promise<Metadata> {
    const [t, locale] = await Promise.all([getTranslations(), getResolvedUiLocale()])
    return createPageMetadata({
      title: t(landing.title),
      description: t(landing.description),
      path,
      contentLanguage: locale,
    })
  }

  async function Page() {
    const template = landing.experienceTemplate
    const translations = getTranslations()
    const [t, user, latest, cards] = await Promise.all([
      translations,
      getCurrentUser(),
      template ? readLatestExperiences(template) : null,
      landing.cards ? readLandingCards(landing.cards.source, translations) : null,
    ])
    const copy = articleLandingCopy(landing, t)
    const { primary, secondary } = copy
    const showPrimary = !user || primary.audience === 'member'
    const breadcrumbs = buildBreadcrumbsForPath(path, {
      isAuthenticated: !!user,
      userRoles: user?.roles,
      tail: [{ name: copy.title, path }],
    })

    return (
      <PageWithAside>
        <div className='max-w-4xl space-y-6 pb-10'>
          <Breadcrumbs items={breadcrumbs} />
          <header className='space-y-5 rounded-xl border border-border bg-muted/30 p-5 sm:p-8'>
            <h1 className='text-balance text-3xl font-semibold tracking-tight sm:text-5xl'>
              {copy.title}
            </h1>
            <p className='max-w-prose text-lg text-muted-foreground'>{copy.description}</p>
            <div className='flex flex-wrap gap-3'>
              {showPrimary && (
                <Button
                  asChild
                  className='h-auto min-h-11 whitespace-normal text-center sm:h-auto sm:min-h-8'
                  size='touch'
                >
                  <Link
                    href={user ? primary.href : buildLoginHref({ next: primary.href })}
                    prefetch={false}
                  >
                    {primary.label}
                  </Link>
                </Button>
              )}
              <Button
                asChild
                className='h-auto min-h-11 whitespace-normal text-center sm:h-auto sm:min-h-8'
                size='touch'
                variant={showPrimary ? 'outline' : 'default'}
              >
                <Link
                  href={secondary.href}
                  prefetch={false}
                >
                  {secondary.label}
                </Link>
              </Button>
            </div>
          </header>

          <div className='grid gap-4 md:grid-cols-2'>
            {copy.sections.map(({ heading, body }) => (
              <section
                key={heading}
                className='space-y-3 rounded-xl border border-border p-5'
              >
                <h2 className='text-xl font-semibold'>{heading}</h2>
                <p className='text-muted-foreground'>{body}</p>
              </section>
            ))}
          </div>

          {template && latest && (
            <LatestExperiences
              data={latest}
              template={template}
              isAuthenticated={!!user}
              t={t}
            />
          )}

          {copy.cards && cards && (
            <LandingCards
              heading={copy.cards.heading}
              viewAll={copy.cards.viewAll}
              items={cards}
            />
          )}

          <section className='space-y-2'>
            <h2 className='font-semibold'>{copy.relatedHeading}</h2>
            <ul className='flex flex-wrap gap-x-4 gap-y-2 text-sm'>
              {copy.related.map(({ href, label }) => (
                <li key={href}>
                  <Link
                    className='text-primary underline-offset-4 hover:underline'
                    href={href}
                    prefetch={false}
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </PageWithAside>
    )
  }

  return { generateMetadata, Page }
}
