import type { ReactNode } from 'react'
import {
  articleLandingCopy,
  type ArticleLandingDefinition,
} from '@ts-shared/route-classification/article-landing-copy'
import { LatestExperiences } from '@/components/posts/latest-experiences'
import { readLatestExperiences } from '@/components/posts/read-latest-experiences'
import { observeSectionRequest } from '@/components/shared/stream-section'
import { renderAuthGatedStreaming } from '@/components/tags/render-auth-gated-streaming'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { LandingCards, LandingCardsSkeleton } from './landing-cards'
import { readLandingCards } from './read-landing-cards'

/** Starts reading the matching experiences. Pass the result to `streamLandingSection`. */
export function startLatestExperiences(template: string): Promise<ReactNode> {
  const section = renderLatestExperiences(template)
  observeSectionRequest(section, 'explore/latest-experiences')
  return section
}

/** Starts reading a topic page's cards. Pass the result to `streamLandingSection`. */
export function startLandingCards(landing: ArticleLandingDefinition): Promise<ReactNode> {
  const section = renderLandingCards(landing)
  observeSectionRequest(section, 'explore/landing-cards')
  return section
}

/** A member gets the guide first and the section when it is ready. Signed out, the page is whole. */
export function streamLandingSection(isAuthenticated: boolean, section: Promise<ReactNode>) {
  return renderAuthGatedStreaming({
    isAuthenticated,
    dataPromise: section,
    renderLoggedOut: content => content,
    renderStreaming: section,
    loadingFallback: <LandingCardsSkeleton />,
    errorFallback: null,
  })
}

async function renderLatestExperiences(template: string): Promise<ReactNode> {
  const [t, user, data] = await Promise.all([
    getTranslations(),
    getCurrentUser(),
    readLatestExperiences(template),
  ])
  if (!data) return null
  return (
    <LatestExperiences
      data={data}
      template={template}
      isAuthenticated={!!user}
      t={t}
    />
  )
}

async function renderLandingCards(landing: ArticleLandingDefinition): Promise<ReactNode> {
  if (!landing.cards) return null
  const translations = getTranslations()
  const [t, items] = await Promise.all([
    translations,
    readLandingCards(landing.cards.source, translations),
  ])
  const { cards } = articleLandingCopy(landing, t)
  if (!cards || !items) return null
  return (
    <LandingCards
      heading={cards.heading}
      viewAll={cards.viewAll}
      items={items}
    />
  )
}
