import { render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { HydrationMarker } from '../hydration-marker'

describe('HydrationMarker', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-hydrated')
  })

  it('marks the document root once it has mounted', () => {
    expect(document.documentElement).not.toHaveAttribute('data-hydrated')
    render(<HydrationMarker />)
    expect(document.documentElement).toHaveAttribute('data-hydrated', 'true')
  })
})
