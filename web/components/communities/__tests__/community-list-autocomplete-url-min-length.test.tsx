import {
  AUTOCOMPLETE_WAIT_TIMEOUT,
  mockFetchUrls,
} from '@/test-helpers/components/communities/community-list-autocomplete.mock-support'

import { describe, vi, afterEach } from 'vitest'
import { render } from '@testing-library/react'
import { CommunityListAutocomplete } from '../community-list-autocomplete'

import { registerUrlMinLengthGuardCases } from '@/test-helpers/components/shared/url-min-length-guard-cases'

describe('CommunityListAutocomplete URL min-length guard', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  registerUrlMinLengthGuardCases({
    renderControl: () =>
      render(
        <CommunityListAutocomplete
          itemType='url'
          onSelect={vi.fn<VitestLooseMock>()}
        />,
      ),
    placeholder: 'Search URLs...',
    clearedEmptyText: 'No results found.',
    mockFetch: mockFetchUrls,
    waitTimeout: AUTOCOMPLETE_WAIT_TIMEOUT,
  })
})
