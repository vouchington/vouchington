import type { Context } from '@jongleberry/api-server'
import { toFrontmatter } from '@modules/utils'
import { headerValue } from '@services/localization'
import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import { bestAcceptLanguageMatch } from '@ts-shared/languages/accept-language'
import { DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'
import { experienceLandingPath, findExperienceLandingSlug } from '@ts-shared/route-classification'
import { createTranslator } from '@ts-shared/ui-messages'
import { catalogTreeFromLeaves } from '@ts-shared/ui-messages/catalog-tree'
import { experienceLandingCopy } from '@ts-shared/ui-messages/experience-landings'
import app from '@voucha/api/app'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

app.route('/md/experiences/:vertical').get((ctx: Context) => {
  const slug = findExperienceLandingSlug(ctx.params.vertical ?? '')
  ctx.assert(slug, 404, 'Experience guide not found')

  const locale =
    bestAcceptLanguageMatch(headerValue(ctx.req.headers['accept-language'])) ?? DEFAULT_UI_LOCALE
  const batch = resolvePublicLocalizationBatch({
    consumer: 'web',
    locales: [locale],
    selectors: ['shared.experienceLanding.*'],
  })
  const t = createTranslator(locale, catalogTreeFromLeaves(batch.messages))
  const copy = experienceLandingCopy(slug, t)
  const frontmatter = toFrontmatter({
    title: copy.title,
    description: copy.description,
    url: new URL(experienceLandingPath(slug), siteOrigin).href,
    language: locale,
  })
  const markdown = `${frontmatter}

# ${copy.title}

${copy.description}

${copy.whatIsExperience}

## ${copy.whatToShare}

- ${copy.details}
- ${copy.outcome}

${copy.privacy}

## ${copy.exampleHeading}

${copy.example}

[${copy.browse}](${new URL('/experiences', siteOrigin).href})
`

  ctx.set('Cache-Control', 'public')
  ctx.set('Content-Language', locale)
  ctx.set('Vary', 'Accept-Language')
  ctx.response.buffer(Buffer.from(markdown, 'utf8'), 'text/markdown; charset=utf-8')
})
