import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RevokeEvalKeys } from '@/components/evals/revoke'

const meta = { component: RevokeEvalKeys, title: 'Account/Evaluation keys' } satisfies Meta<
  typeof RevokeEvalKeys
>
export default meta
export const SavedKey: StoryObj<typeof meta> = {
  args: { initial: [{ id: 'example', provider: 'openai', last_four: '1234' }] },
}
