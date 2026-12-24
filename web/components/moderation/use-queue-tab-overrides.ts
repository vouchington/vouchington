'use client'

import { useState } from 'react'

/**
 * The tab a click or the keyboard chose over the one the URL names. A later navigation on the same
 * page changes the URL's tab without remounting the queue, so it drops both choices.
 */
export function useQueueTabOverrides<Tab>(urlTab: Tab | null) {
  const [keyboardTabOverride, setKeyboardTabOverride] = useState<Tab | null>(null)
  const [selectedTabOverride, setSelectedTabOverride] = useState<Tab | null>(null)
  const [followedTab, setFollowedTab] = useState(urlTab)
  if (followedTab !== urlTab) {
    setFollowedTab(urlTab)
    setSelectedTabOverride(null)
    setKeyboardTabOverride(null)
  }

  return {
    keyboardTabOverride,
    selectedTabOverride,
    setKeyboardTabOverride,
    setSelectedTabOverride,
  }
}
