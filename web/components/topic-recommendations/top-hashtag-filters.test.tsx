import '@/test-helpers/components/shared/list-filters.mock-support'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TopHashtagMapping } from '@/lib/api/client/topic-recommendations'
import { TopHashtagFilters } from './top-hashtag-filters'

describe('TopHashtagFilters', () => {
  it('changes the mapping without searching, then searches with the button', () => {
    const onSearch = vi.fn<() => void>()
    const onMappingChange = vi.fn<(mapping: TopHashtagMapping) => void>()

    render(
      <TopHashtagFilters
        query='travel'
        mapping='all'
        onQueryChange={vi.fn<(query: string) => void>()}
        onMappingChange={onMappingChange}
        onSearch={onSearch}
      />,
    )

    fireEvent.change(screen.getByLabelText('Sort list'), { target: { value: 'linked' } })
    expect(onMappingChange).toHaveBeenCalledExactlyOnceWith('linked')
    expect(onSearch).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(onSearch).toHaveBeenCalledOnce()
  })
})
