import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import type { Context } from '@jongleberry/api-server'
import { toFrontmatter } from '@modules/utils'
import { headerValue } from '@services/localization'
import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import { bestAcceptLanguageMatch } from '@ts-shared/languages/accept-language'
import { DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'
import { clampAnonLimit } from '@services/pagination'
import { getPostIdsCached } from '@services/entity-fetch/search-caches'
import { findExperienceTemplateForGuide } from '@ts-shared/experiences'
import {
  articleLandingPath,
  EXPLORE_INDEX_PATH,
  experienceLandingPath,
  findExperienceLandingSlug,
  type ExperienceLandingSlug,
} from '@ts-shared/route-classification'
import { EXPLORE_GROUPS } from '@ts-shared/route-classification/explore-index'
import {
  articleLandingCopy,
  type ArticleLandingDefinition,
} from '@ts-shared/route-classification/article-landing-copy'
import { findArticleLanding } from '@ts-shared/route-classification/article-landing-registry'
import {
  EXPERIENCE_EXPLAINER_PATH,
  experienceLandingCopy,
} from '@ts-shared/route-classification/experience-landing-copy'
import {
  experienceCreateHref,
  experienceListHref,
  LATEST_EXPERIENCES_LIMIT,
} from '@ts-shared/route-classification/experience-links'
import { latestExperiencesCopy } from '@ts-shared/route-classification/latest-experiences'
import app from '@voucha/api/app'
import {
  listLandingCardLinks,
  listPostLinks,
  MARKDOWN_POST_CARD_CANDIDATE_LIMIT,
} from './landing-cards.mts'
import { markdownLink } from './markdown-link.mts'
import { optionalSection } from './optional-section.mts'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

type Translate = (key: string) => string

app.route('/md/explore').get((ctx: Context) => sendLanding(ctx, renderIndex))

app.route('/md/explore/:vertical').get((ctx: Context) => {
  const term = ctx.params.vertical ?? ''
  const landing = findArticleLanding(term)
  const slug = findExperienceLandingSlug(term)
  ctx.assert(landing || slug, 404, 'Landing page not found')
  return sendLanding(ctx, t =>
    landing ? renderArticleLanding(landing, t) : renderExperienceLanding(slug!, t),
  )
})

interface LandingDocument {
  title: string
  description: string
  path: string
  body: string
}

async function sendLanding(
  ctx: Context,
  render: (t: Translate) => LandingDocument | Promise<LandingDocument>,
) {
  const locale =
    bestAcceptLanguageMatch(headerValue(ctx.req.headers['accept-language'])) ?? DEFAULT_UI_LOCALE
  const batch = resolvePublicLocalizationBatch({
    consumer: 'web',
    locales: [locale],
    selectors: [
      'shared.articleLanding.*',
      'shared.experienceLanding.*',
      'shared.sourceKind.untitled',
      'shared.untitledPost.*',
    ],
  })
  const t: Translate = key => {
    const message = batch.messages[key]
    if (typeof message !== 'string') throw new TypeError(`Expected plain catalog copy for ${key}`)
    return message
  }
  const page = await render(t)
  const frontmatter = toFrontmatter({
    title: page.title,
    description: page.description,
    url: new URL(page.path, siteOrigin).href,
    language: locale,
  })
  const markdown = `${frontmatter}\n\n# ${page.title}\n\n${page.description}\n\n${page.body}\n`

  ctx.set('Content-Language', locale)
  ctx.set('Vary', 'Accept-Language')
  setPublicCacheHeaders(ctx)
  ctx.response.buffer(Buffer.from(markdown, 'utf8'), 'text/markdown; charset=utf-8')
}

function renderIndex(t: Translate): LandingDocument {
  return {
    title: t('shared.articleLanding.index.title'),
    description: t('shared.articleLanding.index.description'),
    path: EXPLORE_INDEX_PATH,
    body: EXPLORE_GROUPS.map(({ heading, pages }) => {
      const links = pages.map(
        ({ href, title, description }) =>
          `- ${markdownLink({ href, label: t(title) })}: ${t(description)}`,
      )
      return `## ${t(heading)}\n\n${links.join('\n')}`
    }).join('\n\n'),
  }
}

export async function renderLatestExperiences(template: string, t: Translate): Promise<string[]> {
  const copy = latestExperiencesCopy(t)
  const { results } = await getPostIdsCached({
    post_types: ['experience'],
    experience_template_key: template,
    sort: 'new',
    limit: clampAnonLimit(MARKDOWN_POST_CARD_CANDIDATE_LIMIT),
  })
  const heading = `## ${copy.heading}`
  if (results.length === 0) {
    const share = markdownLink({ href: experienceCreateHref(template), label: copy.shareFirst })
    return [heading, copy.empty, share]
  }
  const links = await listPostLinks(
    results.map(({ id }) => id),
    t('shared.untitledPost.experience'),
    LATEST_EXPERIENCES_LIMIT,
  )
  return [
    heading,
    ...(links.length > 0 ? [links.join('\n')] : []),
    markdownLink({ href: experienceListHref(template), label: copy.viewAll }),
  ]
}

/** Like the web page, a document with no cards to show leaves the section out. */
async function renderCards(
  landing: ArticleLandingDefinition,
  copy: ReturnType<typeof articleLandingCopy>,
  t: Translate,
): Promise<string[]> {
  if (!landing.cards || !copy.cards) return []
  const links = await listLandingCardLinks(landing.cards.source, t)
  if (links.length === 0) return []
  return [`## ${copy.cards.heading}`, links.join('\n'), markdownLink(copy.cards.viewAll)]
}

async function renderArticleLanding(landing: ArticleLandingDefinition, t: Translate) {
  const copy = articleLandingCopy(landing, t)
  return {
    title: copy.title,
    description: copy.description,
    path: articleLandingPath(landing.slug),
    body: [
      ...copy.sections.map(({ heading, body }) => `## ${heading}\n\n${body}`),
      // A sign-up button does nothing for a reader without a browser session.
      ...(copy.primary.audience === 'member' ? [markdownLink(copy.primary)] : []),
      markdownLink(copy.secondary),
      ...(landing.experienceTemplate
        ? await optionalSection(renderLatestExperiences(landing.experienceTemplate, t))
        : []),
      ...(await optionalSection(renderCards(landing, copy, t))),
      `## ${copy.relatedHeading}`,
      copy.related.map(link => `- ${markdownLink(link)}`).join('\n'),
    ].join('\n\n'),
  }
}

async function renderExperienceLanding(slug: ExperienceLandingSlug, t: Translate) {
  const copy = experienceLandingCopy(slug, t)
  const template = findExperienceTemplateForGuide(copy.guideSlug)
  return {
    title: copy.title,
    description: copy.description,
    path: experienceLandingPath(slug),
    body: [
      copy.whatIsExperience,
      markdownLink({ href: EXPERIENCE_EXPLAINER_PATH, label: copy.explainerTitle }),
      `## ${copy.whatToShare}`,
      `- ${copy.details}\n- ${copy.outcome}`,
      copy.privacy,
      `## ${copy.exampleHeading}`,
      copy.example,
      markdownLink(copy.guideLink ?? { href: '/experiences', label: copy.browse }),
      ...(template
        ? [markdownLink({ href: experienceCreateHref(template), label: copy.share })]
        : []),
      ...(template ? await optionalSection(renderLatestExperiences(template, t)) : []),
    ].join('\n\n'),
  }
}
