import type { ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { NewsPreferencesForm } from '@/components/my/news-preferences-form'

const meta = {
  title: 'Shared/NewsPreferencesForm',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const makeType = (id: string, name: string, slug: string) => ({ id, name, slug, isMuted: false })

const publisherTypes = [
  makeType('t1', 'Mainstream Media', 'mainstream-media'),
  makeType('t2', 'Corporate Media', 'corporate-media'),
  makeType('t3', 'Blog', 'blog'),
  makeType('t4', 'Aggregator', 'aggregator'),
  makeType('t5', 'Forum', 'forum'),
  makeType('t6', 'UGC', 'ugc-platform'),
  makeType('t7', 'Review', 'review'),
]

const Frame = ({ children }: { children: ReactNode }) => (
  <main className='min-h-screen bg-background p-6 text-foreground'>
    <div className='mx-auto max-w-3xl'>{children}</div>
  </main>
)

export const Default: Story = {
  render: () => (
    <Frame>
      <NewsPreferencesForm publisherTypes={publisherTypes} />
    </Frame>
  ),
}

export const Empty: Story = {
  render: () => (
    <Frame>
      <NewsPreferencesForm publisherTypes={[]} />
      <p className='text-sm text-muted-foreground'>
        (Empty — component renders nothing when no publisher types)
      </p>
    </Frame>
  ),
}
