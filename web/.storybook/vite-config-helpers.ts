import { fileURLToPath } from 'node:url'
import { postDetailAlias, postDetailAsideAliases } from './post-detail-aside-aliases'
import { transformWithOxc, type Alias, type Plugin } from 'vite'

export const transformWorkspaceMts = {
  name: 'transform-workspace-mts',
  enforce: 'pre',
  async transform(code, id) {
    if (!id.includes('/ts-shared/') || !id.endsWith('.mts')) return null

    const result = await transformWithOxc(code, id, {
      lang: 'ts',
      target: 'es2022',
    })
    const { code: transformed, map } = result
    if (map == null) return { code: transformed, map: null }

    // The hook's source map input takes sources as (string | null)[]; the Oxc map's type allows undefined.
    return {
      code: transformed,
      map: { ...map, sources: map.sources.map((source) => source ?? null) },
    }
  },
} satisfies Plugin

const STORYBOOK_NEXTJS_FRAMEWORK = /@storybook[/+]nextjs(?:-vite)?[/\\]/

// Next useRouter reads parentRenderTree.data.bfcacheId. Storybook still sets only parentCacheNode.
// bfcacheId 0 is the fallback Next uses when the layout cache node has no id.
function addStorybookParentRenderTree(code: string): string | null {
  if (!code.includes('LayoutRouterContext') || !code.includes('parentCacheNode:')) return null
  if (code.includes('parentRenderTree')) return null

  return code.replaceAll(
    'parentCacheNode:',
    'parentRenderTree:{data:{bfcacheId:0}},parentCacheNode:',
  )
}

export const supplyStorybookParentRenderTree = {
  name: 'storybook-next-parent-render-tree',
  enforce: 'pre',
  transform(code, id) {
    if (!STORYBOOK_NEXTJS_FRAMEWORK.test(id)) return null
    const next = addStorybookParentRenderTree(code)
    if (next == null) return null
    return { code: next, map: null }
  },
} satisfies Plugin

/**
 * Storybook-only Vite aliases that stub out async Server Components (which React 19
 * cannot render client-side) and components that reach live/authenticated client APIs
 * on mount, keeping stories deterministic. Workspace-resolved aliases (e.g. `@ts-shared/*`)
 * are appended last via `workspaceAliases` so they don't shadow these overrides.
 */
export function buildStorybookAliases(workspaceAliases: Alias[]): Alias[] {
  return [
    {
      // AnonymousStructuredDataScript is an async Server Component (calls next/headers).
      // React 19 cannot render async components client-side, so stub it to null.
      find: '@/components/seo/anonymous-structured-data-script',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/anonymous-structured-data-script.ts', import.meta.url),
      ),
    },
    {
      // TrendingTopicsAside is an async Server Component that reaches next/headers via server API helpers.
      find: '@/components/asides/trending-topics-aside',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/trending-topics-aside.tsx', import.meta.url),
      ),
    },
    ...(
      [
        ['@/components/asides/contribute-cta-aside', 'contribute-cta-aside.tsx'],
        ['@/components/asides/upgrade-membership-aside', 'upgrade-membership-aside.tsx'],
      ] as const
    ).map(([find, file]) => ({
      find,
      replacement: fileURLToPath(new URL(`../storybook/mocks/${file}`, import.meta.url)),
    })),
    {
      find: '@/components/communities/communities-sidebar-group',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/communities-sidebar-group.tsx', import.meta.url),
      ),
    },
    {
      // InboxButton opens live client state and notifications APIs; keep browser stories inert.
      find: '@/components/notifications/inbox-button',
      replacement: fileURLToPath(new URL('../storybook/mocks/inbox-button.tsx', import.meta.url)),
    },
    {
      // ModmailInbox reaches client APIs on mount; keep browser stories inert.
      find: '@/components/communities/modmail-inbox',
      replacement: fileURLToPath(new URL('../storybook/mocks/modmail-inbox.tsx', import.meta.url)),
    },
    {
      // UserModNotesPanel expects fixture props before loading moderation context.
      find: '@/components/moderation/user-mod-notes-panel',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/user-mod-notes-panel.tsx', import.meta.url),
      ),
    },
    {
      // ListsSidebarGroup loads authenticated list API data on mount.
      find: '@/components/lists/lists-sidebar-group',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/lists-sidebar-group.tsx', import.meta.url),
      ),
    },
    {
      // FollowButton can delegate to bookmark client APIs without fixture props.
      find: '@/components/shared/follow-button',
      replacement: fileURLToPath(new URL('../storybook/mocks/follow-button.tsx', import.meta.url)),
    },
    {
      // FeedPageHeader is an async Server Component (calls getTranslations(), which
      // reaches next/headers). React 19 cannot render async components client-side, so
      // stub it with a synchronous fixture mirroring the real JSX/labels.
      find: '@/components/feed/feed-page-header',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/feed-page-header.tsx', import.meta.url),
      ),
    },
    {
      // EditPostPage is an async Server Component that reaches auth/server API helpers.
      find: '@/components/posts/edit-post-page',
      replacement: fileURLToPath(new URL('../storybook/mocks/edit-post-page.tsx', import.meta.url)),
    },
    postDetailAlias,
    ...postDetailAsideAliases,
    {
      // ManageTagsTabs awaits server relations. The fixture renders the same card with empty rows.
      find: '@/components/tags/manage-tags-tabs',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/manage-tags-tabs.tsx', import.meta.url),
      ),
    },
    {
      // ReferralValidationsSettings is an async Server Component (calls getTranslations(),
      // which reaches next/headers). React 19 cannot render async components client-side, so
      // stub it.
      find: '@/components/topics/settings/referral-validations-settings',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/referral-validations-settings.tsx', import.meta.url),
      ),
    },
    {
      // ApiKeysManager performs authenticated client API requests on mount.
      find: /^@\/components\/my\/api-keys-manager$/,
      replacement: fileURLToPath(
        new URL('../storybook/mocks/api-keys-manager.tsx', import.meta.url),
      ),
    },
    {
      find: '@/hooks/use-turnstile-token',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/use-turnstile-token.ts', import.meta.url),
      ),
    },
    {
      find: '@/lib/utils/assert-proxied-image-src',
      replacement: fileURLToPath(
        new URL('../storybook/mocks/assert-proxied-image-src.ts', import.meta.url),
      ),
    },
    {
      // Storybook has no platform authenticator, so passkey ceremonies resolve locally.
      find: '@simplewebauthn/browser',
      replacement: fileURLToPath(new URL('../storybook/mocks/webauthn.ts', import.meta.url)),
    },
    {
      find: 'next/headers',
      replacement: fileURLToPath(new URL('../storybook/mocks/next-headers.ts', import.meta.url)),
    },
    {
      find: 'next/script',
      replacement: fileURLToPath(new URL('../storybook/mocks/next-script.tsx', import.meta.url)),
    },
    {
      // Provider buttons load Apple, Facebook, and Google scripts when client IDs are set.
      find: /^@\/hooks\/use-(apple|github|google|linkedin|microsoft|x)-auth$|^@\/hooks\/use-facebook-sdk$/,
      replacement: fileURLToPath(
        new URL('../storybook/mocks/oauth-provider-auth.ts', import.meta.url),
      ),
    },
    {
      // Placement delivery URLs have no Storybook image host, so avatars would stay on initials.
      find: '@/lib/utils/image-url',
      replacement: fileURLToPath(new URL('../storybook/mocks/image-url.ts', import.meta.url)),
    },
    ...(
      [
        ['@/lib/i18n/get-translations', 'get-translations.ts'],
        ['@/lib/i18n/load-server-messages', 'load-server-messages.ts'],
        ['@/lib/i18n/get-resolved-ui-locale', 'get-resolved-ui-locale.ts'],
      ] as const
    ).map(([find, file]) => ({
      find,
      replacement: fileURLToPath(new URL(`../storybook/mocks/${file}`, import.meta.url)),
    })),
    ...workspaceAliases,
  ]
}
