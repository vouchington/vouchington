import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { VouchNoteEditor } from '@/components/web-search/vouch-note-editor'

const meta = {
  title: 'WebSearch/VouchNoteEditor',
  component: VouchNoteEditor,
  args: { id: 'guide', note: null, disabled: false, onSave: fn() },
} satisfies Meta<typeof VouchNoteEditor>
export default meta
type Story = StoryObj<typeof meta>
export const Empty: Story = {}
export const WithNote: Story = { args: { note: 'The planting calendar is helpful.' } }
export const Disabled: Story = { args: { disabled: true } }
