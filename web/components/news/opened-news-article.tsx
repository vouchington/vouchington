'use client'

import { use, useEffect } from 'react'
import { OpenArticle } from './open-article-context'
import { hasNavigatorGlobalPrivacyControl } from '@/lib/privacy/global-privacy-control'
import type { NewsHistoryItems } from './news-history'

type Article = NewsHistoryItems[number]

export function OpenedNewsArticle({ article }: { article: Article }) {
  const open = use(OpenArticle)
  useEffect(() => {
    if (!hasNavigatorGlobalPrivacyControl()) open?.(article)
  }, [article, open])
  return null
}
