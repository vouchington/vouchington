import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import type { Context } from '@jongleberry/api-server'
import { toFrontmatter } from '@modules/utils'
import { headerValue } from '@services/localization'
import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import { bestAcceptLanguageMatch } from '@ts-shared/languages/accept-language'
import { DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'
import { findExperienceTemplateForGuide } from '@ts-shared/experiences'
import { experienceLandingPath, findExperienceLandingSlug } from '@ts-shared/route-classification'
import {
  EXPERIENCE_EXPLAINER_PATH,
  experienceCreateHref,
  experienceLandingCopy,
} from '@ts-shared/route-classification/experience-landing-copy'
import app from '@voucha/api/app'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

app.route('/md/explore/:vertical').get((ctx: Context) => {
  const slug = findExperienceLandingSlug(ctx.params.vertical ?? '')
  ctx.assert(slug, 404, 'Experience guide not found')

  const locale =
    bestAcceptLanguageMatch(headerValue(ctx.req.headers['accept-language'])) ?? DEFAULT_UI_LOCALE
  const batch = resolvePublicLocalizationBatch({
    consumer: 'web',
    locales: [locale],
    selectors: ['shared.experienceLanding.*'],
  })
  const copy = experienceLandingCopy(slug, key => {
    const message = batch.messages[key]
    if (typeof message !== 'string') throw new TypeError(`Expected plain catalog copy for ${key}`)
    return message
  })
  const frontmatter = toFrontmatter({
    title: copy.title,
    description: copy.description,
    url: new URL(experienceLandingPath(slug), siteOrigin).href,
    language: locale,
  })
  const next = copy.guideLink ?? { href: '/experiences', label: copy.browse }
  const template = findExperienceTemplateForGuide(copy.guideSlug)
  const actions = [
    next,
    ...(template ? [{ href: experienceCreateHref(template), label: copy.share }] : []),
  ]
    .map(({ href, label }) => `[${label}](${new URL(href, siteOrigin).href})`)
    .join('\n\n')
  const markdown = `${frontmatter}

# ${copy.title}

${copy.description}

${copy.whatIsExperience}

[${copy.explainerTitle}](${new URL(EXPERIENCE_EXPLAINER_PATH, siteOrigin).href})

## ${copy.whatToShare}

- ${copy.details}
- ${copy.outcome}

${copy.privacy}

## ${copy.exampleHeading}

${copy.example}

${actions}
`

  ctx.set('Content-Language', locale)
  ctx.set('Vary', 'Accept-Language')
  setPublicCacheHeaders(ctx)
  ctx.response.buffer(Buffer.from(markdown, 'utf8'), 'text/markdown; charset=utf-8')
})
