import { expect, test, type Page } from './test.mts'

export async function expectStableLayout(page: Page) {
  const shifts = await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
    if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift'))
      throw new Error('Layout shift measurement is unavailable')
    const observer = new PerformanceObserver(() => {})
    observer.observe({ type: 'layout-shift', buffered: true })
    const entries = observer.takeRecords()
    observer.disconnect()
    return entries.flatMap(entry => {
      const { hadRecentInput, value, sources } = entry as PerformanceEntry & {
        hadRecentInput: boolean
        value: number
        sources: {
          node: Node | null
          previousRect: DOMRectReadOnly
          currentRect: DOMRectReadOnly
        }[]
      }
      if (hadRecentInput) return []
      return [
        {
          value,
          sources: sources.map(({ node, previousRect, currentRect }) => ({
            element: node instanceof Element ? node.outerHTML.slice(0, 130) : node?.nodeName,
            from: [previousRect.x, previousRect.y],
            to: [currentRect.x, currentRect.y],
          })),
        },
      ]
    })
  })
  const total = shifts.reduce((sum, shift) => sum + shift.value, 0)

  await test.info().attach('layout shifts', {
    body: JSON.stringify({ total, shifts }),
    contentType: 'application/json',
  })
  expect(total, JSON.stringify(shifts)).toBeLessThan(0.01)
}
