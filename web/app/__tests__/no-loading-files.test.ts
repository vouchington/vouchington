import { globSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('route segment loading files', () => {
  // A loading.tsx flushes its fallback to every viewer, which commits HTTP 200 before a page
  // below it can redirect or answer 404. Put a SessionSuspense boundary inside the page instead.
  it('has no loading.tsx under web/app', () => {
    const appDirectory = resolve(import.meta.dirname, '..')

    // A failure here lists the files to replace with a boundary inside the page
    // (docs/requirements/navigation/DYNAMIC-RENDERING.md).
    expect(globSync('**/loading.{js,jsx,ts,tsx}', { cwd: appDirectory })).toStrictEqual([])
  })
})
