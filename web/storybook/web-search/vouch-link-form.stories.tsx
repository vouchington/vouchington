import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { VouchLinkForm } from '@/components/web-search/vouch-link-form'

const meta = {
  title: 'WebSearch/VouchLinkForm',
  component: VouchLinkForm,
} satisfies Meta<typeof VouchLinkForm>

export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {}
