import { experienceLandingPath, findExperienceLandingSlug } from '@ts-shared/route-classification'
import { createTranslator } from '@ts-shared/ui-messages'
import { experienceLandingCopy } from '@/lib/experiences/landing-copy'
import { loadServerMessagesForPath } from '@/lib/i18n/load-server-messages'
import { resolveUiLocale } from '@/lib/i18n/resolve-ui-locale'
import { buildAbsoluteUrl } from '@/lib/seo/constants'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ vertical: string }> },
): Promise<Response> {
  const slug = findExperienceLandingSlug((await params).vertical)
  if (!slug) return new Response(null, { status: 404 })

  const path = experienceLandingPath(slug)
  const locale = resolveUiLocale({ acceptLanguage: request.headers.get('accept-language') })
  const messages = await loadServerMessagesForPath(locale, path)
  const copy = experienceLandingCopy(slug, createTranslator(locale, messages))
  const markdown = `---
title: ${JSON.stringify(copy.title)}
description: ${JSON.stringify(copy.description)}
url: ${JSON.stringify(buildAbsoluteUrl(path))}
language: ${locale}
---

# ${copy.title}

${copy.description}

${copy.whatIsExperience}

## ${copy.whatToShare}

- ${copy.details}
- ${copy.outcome}

${copy.privacy}

## ${copy.exampleHeading}

${copy.example}

[${copy.browse}](${buildAbsoluteUrl('/experiences')})
`

  return new Response(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Language': locale,
      Vary: 'Accept-Language',
    },
  })
}
