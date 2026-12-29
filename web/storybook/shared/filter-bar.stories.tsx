import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { FilterBar } from '@/components/shared/filter-bar'
import { ListFilters } from '@/components/shared/list-filters'
import { ViewModeDropdown } from '@/components/shared/view-mode-dropdown'

const meta = {
  title: 'Shared/FilterBar',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const filters = (
  <ListFilters
    searchKind='posts'
    placeholder='Search posts...'
    defaultSort='new'
    sortOptions={[{ label: 'New', value: 'new' }]}
  />
)

export const WithViewToggle: Story = {
  render: () => (
    <FilterBar
      viewToggle={
        <ViewModeDropdown
          value='card'
          onValueChange={() => {}}
          options={[{ label: 'Card', value: 'card', icon: 'card', dataPw: 'story-view-card' }]}
        />
      }
    >
      {filters}
    </FilterBar>
  ),
}

export const WithoutViewToggle: Story = {
  render: () => <FilterBar viewToggle={null}>{filters}</FilterBar>,
}
