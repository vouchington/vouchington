import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { HouseholdFinancialAccess } from '@/components/my/household-financial-access'

const meta = {
  title: 'My/Household Financial Access',
  component: HouseholdFinancialAccess,
  args: { householdId: 'household-1', isOwner: false, granted: false, onChange: () => undefined },
} satisfies Meta<typeof HouseholdFinancialAccess>

export default meta
type Story = StoryObj<typeof meta>

export const MemberNotAllowed: Story = {}

export const MemberAllowed: Story = { args: { granted: true } }

export const OwnerWithoutAccess: Story = { args: { isOwner: true } }

export const OwnerWithAccess: Story = { args: { isOwner: true, granted: true } }
