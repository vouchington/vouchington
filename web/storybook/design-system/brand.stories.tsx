import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { VouchaLogo } from '@/components/brand/voucha-logo'
import { VouchaWordmarkIcon } from '@/components/icons/voucha-brand-icons'

const meta = {
  title: 'Design System/Brand',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const LogoMarks: Story = {
  render: () => (
    <main className='min-h-screen bg-background p-6 text-foreground'>
      <div className='mx-auto flex max-w-md items-center gap-4 rounded-md border p-4'>
        <VouchaLogo className='h-6 w-auto' />
      </div>
    </main>
  ),
  play: async ({ canvasElement }) => {
    const logo = within(canvasElement).getByRole('img', { name: 'Vouchington' })
    const box = logo.getBoundingClientRect()
    const name = within(logo).getByText('Vouchington').getBoundingClientRect()

    // The box is what the navbar lays out around, so the drawn name must not leave it.
    await expect(name.width).toBeGreaterThan(0)
    await expect(name.left).toBeGreaterThanOrEqual(box.left)
    await expect(name.right).toBeLessThanOrEqual(box.right)
  },
}

export const InlineSvgIcons: Story = {
  render: () => (
    <main className='min-h-screen bg-background p-6 text-foreground'>
      <div className='mx-auto flex max-w-md items-center gap-4 rounded-md border p-4'>
        <VouchaWordmarkIcon className='h-6 w-auto' />
      </div>
    </main>
  ),
}
