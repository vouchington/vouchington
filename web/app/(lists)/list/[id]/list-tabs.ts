import type { getTranslations } from '@/lib/i18n/get-translations'

type Translate = Awaited<ReturnType<typeof getTranslations>>

export const TAB_MEDIA_TYPES: Record<string, string | undefined> = {
  reading: 'article',
  watch: 'video',
  listen: 'audio',
}

export function getListMediaTabs(t: Translate) {
  return [
    { key: 'all', label: t('extracted.id.page.all_1d2e3f4a') },
    { key: 'reading', label: t('extracted.id.page.reading_5b6c7d8e') },
    { key: 'watch', label: t('extracted.id.page.watch_9f0a1b2c') },
    { key: 'listen', label: t('extracted.id.page.listen_3d4e5f6a') },
  ] as const
}
