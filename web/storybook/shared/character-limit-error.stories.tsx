import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CharacterLimitError } from '@/components/shared/character-limit-error'

const meta: Meta<typeof CharacterLimitError> = {
  title: 'Shared/CharacterLimitError',
  component: CharacterLimitError,
  args: { id: 'limit', max: 5 },
}
export default meta

type Story = StoryObj<typeof CharacterLimitError>

export const TooLong: Story = { args: { value: '😀😀😀😀😀😀' } }
export const WithinLimit: Story = { args: { value: '😀😀😀😀😀' } }
