import nativeCaptchaConfigDefault from '../../../../api-fixtures/v1/responses/native.captcha-config.default.json'
import nativeContentLimitsDefault from '../../../../api-fixtures/v1/responses/native.content-limits.default.json'
import nativeDynamicConfigHistoryDefault from '../../../../api-fixtures/v1/responses/native.dynamic-config.history.default.json'
import nativeDynamicConfigNamespaceInteger from '../../../../api-fixtures/v1/responses/native.dynamic-config.namespace.integer.json'
import nativeDynamicConfigNamespacesDeveloper from '../../../../api-fixtures/v1/responses/native.dynamic-config.namespaces.developer.json'
import nativeDynamicConfigNamespaceString from '../../../../api-fixtures/v1/responses/native.dynamic-config.namespace.string.json'
import nativeDynamicConfigNamespaceTyped from '../../../../api-fixtures/v1/responses/native.dynamic-config.namespace.typed.json'
import nativeDynamicConfigUpdateChanged from '../../../../api-fixtures/v1/responses/native.dynamic-config.update.changed.json'
import nativeDynamicConfigUpdateNoOp from '../../../../api-fixtures/v1/responses/native.dynamic-config.update.no-op.json'
import nativeFeatureFlagsDefault from '../../../../api-fixtures/v1/responses/native.feature-flags.default.json'
import nativeHackerNewsConfigDefault from '../../../../api-fixtures/v1/responses/native.hacker-news-config.default.json'
import type { CaptchaConfigResponse } from '@/lib/api/server/captcha-config'
import type { ContentLimitsResponse } from '@/lib/content-limits'
import type {
  DynamicConfigHistoryEntry,
  DynamicConfigNamespace,
  DynamicConfigNamespaceSummary,
} from '@/lib/api/client/dynamic-config'
import type { HackerNewsConfig } from '@/lib/hacker-news-config'
import type { getFeatureFlags } from '@/lib/api/server/feature-flags'
import { defineWebApiFixture, type WebApiFixtureDeclaration } from './declaration'

export const DYNAMIC_CONFIG_DECLARATIONS = [
  defineWebApiFixture<CaptchaConfigResponse>()(
    'native.captcha-config.default',
    nativeCaptchaConfigDefault,
    context => context.server.captchaConfig.getCaptchaConfig(),
  ),
  defineWebApiFixture<ContentLimitsResponse>()(
    'native.content-limits.default',
    nativeContentLimitsDefault,
    context => context.server.contentLimits.getContentLimits(),
  ),
  defineWebApiFixture<HackerNewsConfig>()(
    'native.hacker-news-config.default',
    nativeHackerNewsConfigDefault,
    context => context.server.hackerNewsConfig.getHackerNewsConfig(),
  ),
  defineWebApiFixture<{ history: DynamicConfigHistoryEntry[] }>()(
    'native.dynamic-config.history.default',
    nativeDynamicConfigHistoryDefault,
    context => context.client.dynamicConfig.fetchDynamicConfigNamespaceHistory('feature-flags'),
  ),
  defineWebApiFixture<{ namespace: DynamicConfigNamespace }>()(
    'native.dynamic-config.namespace.integer',
    nativeDynamicConfigNamespaceInteger,
    context =>
      context.client.dynamicConfig.fetchDynamicConfigNamespace('post-content-limits-config'),
  ),
  defineWebApiFixture<{ namespace: DynamicConfigNamespace }>()(
    'native.dynamic-config.namespace.string',
    nativeDynamicConfigNamespaceString,
    context => context.client.dynamicConfig.fetchDynamicConfigNamespace('app-attestation-config'),
  ),
  defineWebApiFixture<{ namespace: DynamicConfigNamespace }>()(
    'native.dynamic-config.namespace.typed',
    nativeDynamicConfigNamespaceTyped,
    context => context.client.dynamicConfig.fetchDynamicConfigNamespace('recaptcha-config'),
  ),
  defineWebApiFixture<{
    namespaces: DynamicConfigNamespaceSummary[]
  }>()(
    'native.dynamic-config.namespaces.developer',
    nativeDynamicConfigNamespacesDeveloper,
    context => context.client.dynamicConfig.fetchDynamicConfigNamespaces(),
  ),
  defineWebApiFixture<{
    changed: boolean
    namespace: DynamicConfigNamespace
  }>()('native.dynamic-config.update.changed', nativeDynamicConfigUpdateChanged, context =>
    context.client.dynamicConfig.updateDynamicConfigNamespace(
      'feature-flags',
      { fediverse: true },
      { fediverse: false },
    ),
  ),
  defineWebApiFixture<{
    changed: boolean
    namespace: DynamicConfigNamespace
  }>()('native.dynamic-config.update.no-op', nativeDynamicConfigUpdateNoOp, context =>
    context.client.dynamicConfig.updateDynamicConfigNamespace(
      'feature-flags',
      {
        fediverse: false,
      },
      { fediverse: false },
    ),
  ),
  defineWebApiFixture<Awaited<ReturnType<typeof getFeatureFlags>>>()(
    'native.feature-flags.default',
    nativeFeatureFlagsDefault,
    context => context.server.featureFlags.getFeatureFlags(),
  ),
] as const satisfies readonly WebApiFixtureDeclaration<string, unknown>[]
