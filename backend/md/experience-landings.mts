import type { Context } from '@jongleberry/api-server'
import { toFrontmatter } from '@modules/utils'
import { headerValue } from '@services/localization'
import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import { bestAcceptLanguageMatch } from '@ts-shared/languages/accept-language'
import { DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'
import { experienceLandingPath, findExperienceLandingSlug } from '@ts-shared/route-classification'
import {
  EXPERIENCE_EXPLAINER_PATH,
  experienceLandingCopy,
} from '@ts-shared/route-classification/experience-landing-copy'
import app from '@voucha/api/app'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

function landingHandler(section: 'experiences' | 'explore') {
  return (ctx: Context) => {
    const slug = findExperienceLandingSlug(ctx.params.vertical ?? '')
    ctx.assert(
      slug && experienceLandingPath(slug) === `/${section}/${slug}`,
      404,
      'Experience guide not found',
    )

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
    const actions = copy.cardLinks
      ? `[${copy.cardLinks.label}](${new URL(copy.cardLinks.guide, siteOrigin).href})

[${copy.cardLinks.share}](${new URL(copy.cardLinks.create, siteOrigin).href})`
      : `[${copy.browse}](${new URL('/experiences', siteOrigin).href})`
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

    ctx.set('Cache-Control', 'public')
    ctx.set('Content-Language', locale)
    ctx.set('Vary', 'Accept-Language')
    ctx.response.buffer(Buffer.from(markdown, 'utf8'), 'text/markdown; charset=utf-8')
  }
}
app.route('/md/experiences/:vertical').get(landingHandler('experiences'))
app.route('/md/explore/:vertical').get(landingHandler('explore'))
