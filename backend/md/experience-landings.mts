import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import type { Context } from '@jongleberry/api-server'
import { toFrontmatter } from '@modules/utils'
import { headerValue } from '@services/localization'
import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import { bestAcceptLanguageMatch } from '@ts-shared/languages/accept-language'
import { DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'
import { findExperienceTemplateForGuide } from '@ts-shared/experiences'
import {
  articleLandingPath,
  experienceLandingPath,
  findExperienceLandingSlug,
  type ExperienceLandingSlug,
} from '@ts-shared/route-classification'
import {
  articleLandingCopy,
  type ArticleLandingDefinition,
} from '@ts-shared/route-classification/article-landing-copy'
import { findArticleLanding } from '@ts-shared/route-classification/article-landing-registry'
import {
  EXPERIENCE_EXPLAINER_PATH,
  experienceCreateHref,
  experienceLandingCopy,
} from '@ts-shared/route-classification/experience-landing-copy'
import app from '@voucha/api/app'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

type Translate = (key: string) => string

function markdownLink({ href, label }: { href: string; label: string }): string {
  return `[${label}](${new URL(href, siteOrigin).href})`
}

app.route('/md/explore/:vertical').get((ctx: Context) => {
  const term = ctx.params.vertical ?? ''
  const landing = findArticleLanding(term)
  const slug = findExperienceLandingSlug(term)
  ctx.assert(landing || slug, 404, 'Landing page not found')

  const locale =
    bestAcceptLanguageMatch(headerValue(ctx.req.headers['accept-language'])) ?? DEFAULT_UI_LOCALE
  const batch = resolvePublicLocalizationBatch({
    consumer: 'web',
    locales: [locale],
    selectors: ['shared.articleLanding.*', 'shared.experienceLanding.*'],
  })
  const t: Translate = key => {
    const message = batch.messages[key]
    if (typeof message !== 'string') throw new TypeError(`Expected plain catalog copy for ${key}`)
    return message
  }
  const page = landing ? renderArticleLanding(landing, t) : renderExperienceLanding(slug!, t)
  const frontmatter = toFrontmatter({
    title: page.title,
    description: page.description,
    url: new URL(page.path, siteOrigin).href,
    language: locale,
  })
  const markdown = `${frontmatter}

# ${page.title}

${page.description}

${page.body}
`

  ctx.set('Content-Language', locale)
  ctx.set('Vary', 'Accept-Language')
  setPublicCacheHeaders(ctx)
  ctx.response.buffer(Buffer.from(markdown, 'utf8'), 'text/markdown; charset=utf-8')
})

function renderArticleLanding(landing: ArticleLandingDefinition, t: Translate) {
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
      `## ${copy.relatedHeading}`,
      copy.related.map(link => `- ${markdownLink(link)}`).join('\n'),
    ].join('\n\n'),
  }
}

function renderExperienceLanding(slug: ExperienceLandingSlug, t: Translate) {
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
    ].join('\n\n'),
  }
}
