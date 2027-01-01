import { describe, expect, it } from 'vitest'
import { SUPPORTED_UI_LOCALES } from '@ts-shared/languages/ui-locales'
import { ERROR_PAGE_MESSAGES } from '@/lib/i18n/error-page-messages.generated.mts'
import { errorPageMessagesFrom } from '../error-page-messages.mts'

const ALIASES = [
  { consumer: 'web', alias: 'extracted.api.errorHelpers.gone', copyId: 'gone' },
  { consumer: 'web', alias: 'extracted.app.error.retry', copyId: 'retry' },
  { consumer: 'web', alias: 'extracted.app.globalError.retry', copyId: 'retry' },
  { consumer: 'web', alias: 'nav.home', copyId: 'home' },
  { consumer: 'swift', alias: 'extracted.app.error.native', copyId: 'native' },
]

describe('error page messages', () => {
  it('takes only the error pages’ web text, in every language', () => {
    const messages = errorPageMessagesFrom(
      ALIASES,
      new Map(
        ['en', 'fr'].map(locale => [
          locale,
          [
            { id: 'gone', value: `Gone ${locale}` },
            { id: 'retry', value: `Retry ${locale}` },
          ],
        ]),
      ),
    )

    expect(Object.keys(messages)).toEqual(['en', 'fr'])
    expect(messages.fr).toEqual({
      'extracted.api.errorHelpers.gone': 'Gone fr',
      'extracted.app.error.retry': 'Retry fr',
      'extracted.app.globalError.retry': 'Retry fr',
    })
  })

  it('has text for exactly the supported interface languages', () => {
    expect(Object.keys(ERROR_PAGE_MESSAGES).toSorted()).toEqual(
      [...SUPPORTED_UI_LOCALES].toSorted(),
    )
  })

  it('fails the build when a translation or a whole group is missing', () => {
    expect(() =>
      errorPageMessagesFrom(ALIASES, new Map([['en', [{ id: 'gone', value: 'Gone' }]]])),
    ).toThrow('Error page text extracted.app.error.retry needs a plain en translation')
    expect(() => errorPageMessagesFrom(ALIASES.slice(1), new Map())).toThrow(
      'The catalog has no extracted.api.errorHelpers.* text',
    )
  })
})
