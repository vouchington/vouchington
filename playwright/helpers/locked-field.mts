import type { Locator } from '@playwright/test'
import { expect } from './test.mts'

/**
 * Checks the focus while a request holds the field. Afterwards is too late: BusyButtonFocus gives
 * the focus back to a field that lost it, but only when the keyboard was used last.
 */
export async function expectLockedWithFocus(field: Locator): Promise<void> {
  await expect(field).not.toBeEditable()
  // The browser takes the focus from a disabled field when it renders the next frame.
  await field.evaluate(
    () =>
      new Promise<void>(resolve => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve())
        })
      }),
  )
  await expect(field).toBeFocused({ timeout: 1 })
}
