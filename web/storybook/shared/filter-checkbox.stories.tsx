import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { FilterCheckbox } from '@/components/shared/filter-checkbox'
import { SearchSubmitButton } from '@/components/shared/search-submit-button'

const meta = {
  title: 'Shared/FilterCheckbox',
  component: FilterCheckbox,
  args: { label: 'Unread only', checked: false, onCheckedChange: () => {} },
} satisfies Meta<typeof FilterCheckbox>

export default meta
type Story = StoryObj<typeof meta>

export const Off: Story = {}

export const On: Story = { args: { checked: true } }

function FilterRow({ label }: { label: string }) {
  const [checked, setChecked] = useState(false)
  return (
    <div className='flex items-center gap-2'>
      <SearchSubmitButton label='Search' />
      <FilterCheckbox
        label={label}
        checked={checked}
        onCheckedChange={setChecked}
      />
    </div>
  )
}

export const BesideSubmit: Story = { render: args => <FilterRow label={args.label} /> }
