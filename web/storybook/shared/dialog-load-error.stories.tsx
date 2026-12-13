import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, fn, within } from 'storybook/test'
import { DialogLoadError } from '@/components/shared/dialog-load-error'

const meta = {
  title: 'Shared/Dialog Load Error',
  component: DialogLoadError,
  args: { onOpenChange: fn() },
} satisfies Meta<typeof DialogLoadError>

export default meta
type Story = StoryObj<typeof meta>

export const FailedDownload: Story = {
  async play({ canvasElement }) {
    const body = within(canvasElement.ownerDocument.body)
    await expect(
      await body.findByRole('dialog', { name: 'Couldn’t open this dialog' }),
    ).toBeVisible()
    await expect(body.getByRole('button', { name: 'Reload page' })).toBeEnabled()
    await expect(body.getByRole('button', { name: 'Close' })).toBeEnabled()
  },
}
