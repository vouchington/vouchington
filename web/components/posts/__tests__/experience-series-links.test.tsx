import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ExperienceSeriesLinks } from '../experience-series-links'

const member = {
  slug: null,
  declared_language: null,
  lingua_rs_detected_language: null,
}

describe('ExperienceSeriesLinks', () => {
  it('marks each member title with its own content language', () => {
    render(
      <ExperienceSeriesLinks
        label='Latest'
        untitled='Untitled'
        currentPostId='current'
        members={[
          { ...member, id: 'declared', title: 'تلقيت قرارا', declared_language: 'ar' },
          {
            ...member,
            id: 'current',
            title: 'Décision reçue',
            lingua_rs_detected_language: 'fr',
          },
          { ...member, id: 'unknown', title: 'Update' },
        ]}
      />,
    )

    const declared = screen.getByRole('link', { name: 'تلقيت قرارا' })
    expect(declared).toHaveAttribute('lang', 'ar')
    expect(declared).toHaveAttribute('dir', 'rtl')
    const current = screen.getByText('Décision reçue')
    expect(current).toHaveAttribute('aria-current', 'true')
    expect(current).toHaveAttribute('lang', 'fr')
    expect(current).toHaveAttribute('dir', 'ltr')
    const unknown = screen.getByRole('link', { name: 'Update' })
    expect(unknown).toHaveAttribute('lang', '')
    expect(unknown).toHaveAttribute('dir', 'auto')
  })

  it('leaves the untitled fallback in the interface language', () => {
    render(
      <ExperienceSeriesLinks
        label='Latest'
        untitled='Untitled'
        members={[{ ...member, id: 'blank', title: ' ' }]}
      />,
    )

    const fallback = screen.getByRole('link', { name: 'Untitled' })
    expect(fallback).not.toHaveAttribute('lang')
    expect(fallback).not.toHaveAttribute('dir')
  })
})
