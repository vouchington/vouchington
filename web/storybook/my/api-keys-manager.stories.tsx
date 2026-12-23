import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ApiKeysManager } from '../../components/my/api-keys-manager'
import { clearMyAccountFixture, setMyAccountFixture } from '@/storybook/mocks/my-account-fixture'
import { StoryFrame } from '@/storybook/story-frame'
import type { ApiKey } from '@/types/api-keys'
import { storybookScopeCatalogResponse } from './fixtures/scope-catalog'

const meta = {
  title: 'My/Api Keys Manager',
  beforeEach() {
    setMyAccountFixture()
    return () => clearMyAccountFixture()
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const pageInfo = { has_next_page: false, end_cursor: null, start_cursor: null }

const keys: ApiKey[] = [
  {
    id: '019f38fe-0000-7000-8000-0000000000a1',
    prefix: 'vk_rss',
    type: 'rss',
    label: 'Fintech Daily reader',
    permissions: ['rss:read'],
    created_at: '2026-05-10T12:00:00.000Z',
    last_used_at: '2026-09-01T15:04:00.000Z',
    revoked_at: null,
    expires_at: null,
    replaced_by_api_key_id: null,
    expiry_reminder_sent_at: null,
    updated_at: '2026-09-01T15:04:00.000Z',
  },
  {
    id: '019f38fe-0000-7000-8000-0000000000a2',
    prefix: 'vk_mcp',
    type: 'mcp',
    label: 'Old laptop MCP',
    permissions: ['mcp.user:read'],
    created_at: '2026-02-02T12:00:00.000Z',
    last_used_at: '2026-04-11T09:00:00.000Z',
    revoked_at: '2026-06-01T12:00:00.000Z',
    expires_at: null,
    replaced_by_api_key_id: null,
    expiry_reminder_sent_at: null,
    updated_at: '2026-06-01T12:00:00.000Z',
  },
]

async function expectRealManager({ canvasElement }: { canvasElement: HTMLElement }) {
  const canvas = within(canvasElement)
  await expect(await canvas.findByText('Example RSS URL with API key:')).toBeVisible()
  await expect(canvas.queryByText('Storybook-safe API key manager placeholder')).toBeNull()
}

export const WithKeys: Story = {
  render: () => (
    <StoryFrame>
      <ApiKeysManager
        initialData={{ results: keys, page_info: pageInfo }}
        scopeCatalog={storybookScopeCatalogResponse}
      />
    </StoryFrame>
  ),
  play: async context => {
    await expectRealManager(context)
    await expect(within(context.canvasElement).getByText('Fintech Daily reader')).toBeVisible()
  },
}

export const Empty: Story = {
  render: () => (
    <StoryFrame>
      <ApiKeysManager
        initialData={{ results: [], page_info: pageInfo }}
        scopeCatalog={storybookScopeCatalogResponse}
      />
    </StoryFrame>
  ),
  play: expectRealManager,
}

export const ConfirmsBeforeRotating: Story = {
  render: WithKeys.render,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Rotate' }))
    const dialog = await within(canvasElement.ownerDocument.body).findByTestId('mfa-reauth-dialog')
    await expect(dialog).toHaveTextContent('before creating or rotating an API key')
  },
}
