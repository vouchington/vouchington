import { expect, type Page } from '@playwright/test'
import { SHORT_WAIT_TIMEOUT_MS } from '../timeouts.mts'

/** Names the first elements that reach past the right edge of the window. */
function readOverflow(): string {
  const scrollWidth = document.documentElement.scrollWidth
  const innerWidth = window.innerWidth
  if (scrollWidth <= innerWidth) return 'ok'
  const offenders: string[] = []
  for (const el of document.querySelectorAll('*')) {
    const rect = el.getBoundingClientRect()
    if (rect.right > innerWidth + 1) {
      const tag = el.tagName.toLowerCase()
      const pw = el.getAttribute('data-pw')
      const id = el.id ? `#${el.id}` : ''
      const cls =
        typeof el.className === 'string'
          ? el.className.trim().split(/\s+/).slice(0, 3).join('.')
          : ''
      offenders.push(
        `${tag}${id}${pw ? `[data-pw=${pw}]` : ''}${cls ? `.${cls}` : ''}@${Math.round(rect.right)}`,
      )
      if (offenders.length >= 5) break
    }
  }
  return `scrollWidth=${scrollWidth} > innerWidth=${innerWidth}; offenders=[${offenders.join(', ')}]`
}

export async function assertNoNarrowOverflow(page: Page, label: string): Promise<void> {
  await expect
    .poll(() => page.evaluate(readOverflow), {
      message: `${label}: horizontal overflow detected`,
      timeout: SHORT_WAIT_TIMEOUT_MS,
      intervals: [50, 100],
    })
    .toBe('ok')
}
