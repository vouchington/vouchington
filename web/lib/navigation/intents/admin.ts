import { Settings2, ShieldAlert, TrendingUp } from 'lucide-react'

import { DYNAMIC_CONFIG_VIEWER_ROLES } from '../../auth/dynamic-config-access'
import type { NavIntent } from './types'

const DYNAMIC_CONFIG_NAV_ROLES = ['administrator', ...DYNAMIC_CONFIG_VIEWER_ROLES] as const

export const ADMIN_INTENTS: readonly NavIntent[] = [
  {
    id: 'moderation',
    label: 'extracted.intents.admin.moderation_126d4415',
    icon: ShieldAlert,
    requiresAuth: true,
    groups: [
      {
        label: 'extracted.intents.admin.moderation_126d4415',
        dataPw: 'sidebar-group-admin-moderation',
        roles: ['administrator'] as const,
        items: [
          {
            label: 'extracted.intents.admin.reports_dacca3cb',
            href: '/reports',
            dataPw: 'sidebar-link-reports',
          },
          {
            label: 'extracted.intents.admin.appeals_03e8c5a5',
            href: '/appeals',
            dataPw: 'sidebar-link-appeals',
          },
          {
            label: 'extracted.intents.admin.reviewDisputes_25c25858',
            href: '/disputes',
            dataPw: 'sidebar-link-review-disputes',
          },
          {
            label: 'extracted.intents.admin.modLog_7d4b507b',
            href: '/admin/modlog',
            dataPw: 'sidebar-link-mod-log',
          },
          {
            label: 'extracted.intents.admin.modAnalytics_0a733791',
            href: '/admin/moderation-analytics',
            dataPw: 'sidebar-link-mod-analytics',
          },
          {
            label: 'extracted.intents.admin.reportIntegrity_7d7661b2',
            href: '/report-integrity/flags',
            dataPw: 'sidebar-link-report-integrity',
          },
          {
            label: 'extracted.intents.admin.oauthApps_ed52067f',
            href: '/admin/oauth-clients',
            dataPw: 'sidebar-link-oauth-clients',
          },
        ],
      },
      {
        label: 'extracted.intents.admin.copyright_8dfc77ab',
        dataPw: 'sidebar-group-copyright',
        roles: ['administrator', 'moderator'] as const,
        items: [
          {
            label: 'extracted.intents.admin.caseQueue_61feff77',
            href: '/copyright/review-queue',
            dataPw: 'sidebar-link-copyright-review-queue',
          },
          {
            label: 'extracted.intents.admin.emailIntake_6b1eaab7',
            href: '/copyright/email-review',
            dataPw: 'sidebar-link-copyright-email-review',
          },
        ],
      },
      {
        label: 'extracted.intents.productPosts.posts_a80811cf',
        dataPw: 'sidebar-group-post-review',
        roles: ['administrator', 'moderator'] as const,
        items: [
          {
            label: 'extracted.intents.admin.reviewQueue_83c3c922',
            href: '/posts/review-queue',
            dataPw: 'sidebar-link-review-queue',
          },
        ],
      },
      {
        label: 'extracted.intents.admin.myCases_d27ecf6f',
        dataPw: 'sidebar-group-my-moderation',
        requiresAuth: true,
        items: [
          {
            label: 'extracted.intents.admin.myAppeals_1e44b863',
            href: '/my/appeals',
            dataPw: 'sidebar-nav-my-appeals',
            requiresAuth: true,
          },
          {
            label: 'extracted.intents.admin.myDisputes_c988b30a',
            href: '/my/disputes',
            dataPw: 'sidebar-nav-my-disputes',
            requiresAuth: true,
          },
          {
            label: 'extracted.intents.admin.myReports_cc6e3f45',
            href: '/my/reports',
            dataPw: 'sidebar-nav-my-reports',
            requiresAuth: true,
          },
        ],
      },
    ],
  },
  {
    id: 'engineering',
    label: 'extracted.intents.admin.engineering_729bb48d',
    icon: Settings2,
    roles: DYNAMIC_CONFIG_NAV_ROLES,
    groups: [
      {
        label: 'extracted.intents.admin.operations_a7c17fa0',
        dataPw: 'sidebar-group-admin-operations',
        roles: ['administrator'] as const,
        items: [
          {
            label: 'extracted.intents.admin.queues_be77db11',
            href: '/admin/queues',
            dataPw: 'sidebar-link-queues',
            exact: true,
          },
          {
            label: 'extracted.intents.admin.postgresql_cc52d032',
            href: '/admin/postgresql',
            dataPw: 'sidebar-link-postgresql',
          },
          {
            label: 'extracted.intents.admin.valkey_2392ad6b',
            href: '/admin/valkey',
            dataPw: 'sidebar-link-valkey',
          },
          {
            label: 'extracted.intents.admin.aiCosts_75cce222',
            href: '/admin/ai-costs',
            dataPw: 'sidebar-link-ai-costs',
          },
          {
            label: 'evals.title',
            href: '/admin/evals',
            dataPw: 'sidebar-link-evals',
          },
        ],
      },
      {
        label: 'extracted.intents.admin.dynamicConfig_59cf5829',
        dataPw: 'sidebar-group-dynamic-config',
        items: [
          {
            label: 'extracted.intents.admin.dynamicConfig_59cf5829',
            href: '/admin/dynamic-config',
            dataPw: 'sidebar-link-admin-dynamic-config',
          },
        ],
      },
    ],
  },
  {
    id: 'growth',
    label: 'extracted.intents.admin.growth_66b06e99',
    icon: TrendingUp,
    roles: ['administrator', 'investor'] as const,
    groups: [
      {
        label: 'extracted.intents.admin.growth_66b06e99',
        dataPw: 'sidebar-group-admin-growth',
        items: [
          {
            label: 'extracted.intents.admin.growth_66b06e99',
            href: '/growth',
            dataPw: 'sidebar-link-growth',
          },
        ],
      },
    ],
  },
]
