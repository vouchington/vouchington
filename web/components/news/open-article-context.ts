import { createContext } from 'react'
import type { NewsHistoryItems } from './news-history'

export const OpenArticle = createContext<((article: NewsHistoryItems[number]) => void) | null>(null)
