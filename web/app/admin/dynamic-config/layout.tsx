import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createNoIndexMetadata } from '@/lib/seo/metadata'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createNoIndexMetadata(t('extracted.dynamicConfig.page.dynamicConfigAdmin'))
}

/**
 * Sets page-specific metadata for /admin/dynamic-config without calling requireAdmin(),
 * because AdminLayout intentionally permits non-admin roles with canAccessDynamicConfig().
 */
export default function DynamicConfigLayout({ children }: { children: ReactNode }) {
  return children
}
