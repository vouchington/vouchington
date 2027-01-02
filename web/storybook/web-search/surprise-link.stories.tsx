import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { SurpriseLink } from '@/components/web-search/surprise-link'
import { webSearchHref } from '@/components/web-search/web-search-href'

const meta = { title: 'WebSearch/SurpriseLink', component: SurpriseLink } satisfies Meta<
  typeof SurpriseLink
>
export default meta
export const Community: StoryObj<typeof meta> = {
  args: { scope: 'community', query: '', returnHref: webSearchHref('community') },
}
