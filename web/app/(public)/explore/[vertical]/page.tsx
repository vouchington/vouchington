import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { findExperienceTemplateForGuide } from '@ts-shared/experiences'
import { experienceLandingPath, findExperienceLandingSlug } from '@ts-shared/route-classification'
import { findSearchLandingGuide } from '@ts-shared/route-classification/experience-landings'
import { PageWithAside } from '@/components/page-with-aside'
import { LatestExperiences } from '@/components/posts/latest-experiences'
import { readLatestExperiences } from '@/components/posts/read-latest-experiences'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { buildLoginHref } from '@/lib/auth/login-url'
import {
  EXPERIENCE_EXPLAINER_PATH,
  experienceLandingCopy,
} from '@ts-shared/route-classification/experience-landing-copy'
import { experienceCreateHref } from '@ts-shared/route-classification/experience-links'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createPageMetadata } from '@/lib/seo/metadata'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ vertical: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const slug = findExperienceLandingSlug((await params).vertical)
  if (!slug) notFound()

  const [t, locale] = await Promise.all([getTranslations(), getResolvedUiLocale()])
  const { title, description } = experienceLandingCopy(slug, t)
  return createPageMetadata({
    title,
    description,
    path: experienceLandingPath(slug),
    contentLanguage: locale,
  })
}

export default async function ExperienceLandingPage({ params }: PageProps) {
  const slug = findExperienceLandingSlug((await params).vertical)
  if (!slug) notFound()

  const template = findExperienceTemplateForGuide(findSearchLandingGuide(slug) ?? slug)
  const [t, user, latest] = await Promise.all([
    getTranslations(),
    getCurrentUser(),
    template ? readLatestExperiences(template) : null,
  ])
  const path = experienceLandingPath(slug)
  const copy = experienceLandingCopy(slug, t)
  const breadcrumbs = buildBreadcrumbsForPath(path, {
    isAuthenticated: !!user,
    userRoles: user?.roles,
    tail: [
      { name: copy.browse, path: '/experiences' },
      { name: copy.title, path },
    ],
  })
  const createHref = template && experienceCreateHref(template)
  const shareHref = createHref && (user ? createHref : buildLoginHref({ next: createHref }))

  return (
    <PageWithAside>
      <div className='max-w-4xl space-y-6 pb-10'>
        <Breadcrumbs items={breadcrumbs} />
        <header className='space-y-5 rounded-xl border border-border bg-muted/30 p-5 sm:p-8'>
          <h1 className='text-balance text-3xl font-semibold tracking-tight sm:text-5xl'>
            {copy.title}
          </h1>
          <p className='max-w-prose text-lg text-muted-foreground'>{copy.description}</p>
          <p className='max-w-prose'>{copy.whatIsExperience}</p>
          <Link
            className='inline-block py-1 text-sm underline underline-offset-4'
            href={EXPERIENCE_EXPLAINER_PATH}
          >
            {copy.explainerTitle}
          </Link>
          <div className='flex flex-wrap gap-3'>
            {shareHref && (
              <Button
                asChild
                className='h-auto min-h-11 whitespace-normal text-center sm:h-auto sm:min-h-8'
                size='touch'
              >
                <Link
                  href={shareHref}
                  prefetch={false}
                >
                  {copy.share}
                </Link>
              </Button>
            )}
            <Button
              asChild
              className='h-auto min-h-11 whitespace-normal text-center sm:h-auto sm:min-h-8'
              size='touch'
              variant='outline'
            >
              <Link
                href={copy.guideLink?.href ?? '/experiences'}
                prefetch={false}
              >
                {copy.guideLink?.label ?? copy.browse}
              </Link>
            </Button>
          </div>
        </header>

        <div className='grid gap-4 md:grid-cols-2'>
          <section className='space-y-3 rounded-xl border border-border p-5'>
            <h2 className='text-xl font-semibold'>{copy.whatToShare}</h2>
            <ul className='list-disc space-y-2 pl-5'>
              <li>{copy.details}</li>
              <li>{copy.outcome}</li>
            </ul>
            <p className='text-sm text-muted-foreground'>{copy.privacy}</p>
          </section>
          <section className='space-y-3 rounded-xl border border-border p-5'>
            <h2 className='text-xl font-semibold'>{copy.exampleHeading}</h2>
            <p className='text-muted-foreground'>{copy.example}</p>
          </section>
        </div>

        {template && latest && (
          <LatestExperiences
            data={latest}
            template={template}
            isAuthenticated={!!user}
            t={t}
          />
        )}
      </div>
    </PageWithAside>
  )
}
