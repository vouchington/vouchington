import { expect, type Locator } from '@playwright/test'

/**
 * Everything in an open popup can be reached: the popup is inside the window, and a person can scroll
 * to each control in it. Scrolling a box that hides its overflow works from a script but not for a
 * person, so a control that needs it is reported.
 */
export async function assertPopupReachable(popup: Locator, name: string) {
  await expect(popup, `${name}: is open`).toBeVisible()
  // The popup zooms in, which scales every box until the animation ends.
  await popup.evaluate(element =>
    Promise.all(element.getAnimations().map(animation => animation.finished)),
  )
  const problems = await popup.evaluate(element => {
    const found: string[] = []
    const outside = (box: DOMRect) =>
      box.top < -1 ||
      box.left < -1 ||
      box.bottom > window.innerHeight + 1 ||
      box.right > window.innerWidth + 1
    const own = element.getBoundingClientRect()
    if (outside(own)) {
      found.push(
        `popup spans ${Math.round(own.left)},${Math.round(own.top)} to ${Math.round(own.right)},${Math.round(own.bottom)}`,
      )
    }
    const controls = element.querySelectorAll(
      'a[href], button, input, select, textarea, [role^="menuitem"], [role="option"]',
    )
    let checked = 0
    for (const control of controls) {
      if (!control.checkVisibility({ visibilityProperty: true })) continue
      checked += 1
      control.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      let hiddenScroll = false
      for (let box: Element | null = control.parentElement; box; box = box.parentElement) {
        const style = getComputedStyle(box)
        if (
          (box.scrollTop > 0 && /hidden|clip/.test(style.overflowY)) ||
          (box.scrollLeft !== 0 && /hidden|clip/.test(style.overflowX))
        ) {
          // Radix locks the page behind a dialog, so only boxes of the popup count.
          hiddenScroll ||= element.contains(box)
        }
      }
      if (outside(control.getBoundingClientRect()) || hiddenScroll) {
        found.push(
          `cannot reach ${control.getAttribute('aria-label') ?? control.textContent.trim()}`,
        )
      }
    }
    if (checked === 0) found.push('no visible controls')
    return found
  })
  expect(problems, name).toStrictEqual([])
}
