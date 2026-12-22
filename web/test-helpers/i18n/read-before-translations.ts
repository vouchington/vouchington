import { type Mock, vi } from 'vitest'

// Import this before the page under test, so the translator it loads is the gated one.
const gate = vi.hoisted(() => vi.fn<() => Promise<void> | undefined>())

vi.mock(import('@/lib/i18n/get-translations'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    getTranslations: (async () => {
      await gate()
      return actual.getTranslations()
    }) as typeof actual.getTranslations,
  }
})

/**
 * Renders with translations pending and releases them only once `read` is called, so a render that
 * awaits translations first never finishes. The read answers `undefined`; where the page then ends
 * (content, `notFound`, a redirect) is not what this checks.
 */
export async function renderWhileTranslationsPend(read: Mock, render: () => unknown) {
  const translations = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  gate.mockReturnValue(translations.promise)
  read.mockImplementationOnce(() => {
    started.resolve()
    return Promise.resolve(undefined)
  })
  const page = Promise.resolve(render()).catch(() => undefined)
  await started.promise
  translations.resolve()
  await page
  gate.mockReset()
}
