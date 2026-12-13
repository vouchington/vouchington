import type { ListResponse } from '@/types/api-responses'
import type { Household, HouseholdMembership, HouseholdSectionListItem } from '@/types/my'

export type HouseholdListPage = ListResponse<Household> & {
  membership_pages?: Record<string, ListResponse<HouseholdMembership>>
}

export function sharedSections(page: HouseholdListPage): ListResponse<HouseholdSectionListItem> {
  return {
    page_info: page.page_info,
    results: page.results.map(household => {
      const members = page.membership_pages?.[household.id]
      return {
        id: household.id,
        section: {
          household,
          isOwner: false,
          memberships: members?.results ?? [],
          membershipPageInfo: members?.page_info ?? {
            has_next_page: false,
            start_cursor: null,
            end_cursor: null,
          },
          membershipLoadError: !members,
        },
      }
    }),
  }
}
