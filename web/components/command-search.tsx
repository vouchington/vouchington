'use client'

// Global search dialog with entity-type tabs and page shortcut autocomplete.

import { recordFilter } from '@/lib/api/client/reader-interaction'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { CommandDialog, CommandInput, CommandList } from '@/components/ui/command'
import {
  type SearchTab,
  type SearchResults,
  EMPTY_RESULTS,
  getSearchTabs,
  getMatchingShortcuts,
} from './command-search-data'
import { useFeatureFlags } from '@/lib/feature-flags/use-feature-flags'
import { ResultGroups } from './command-search/result-groups'
import { hasVisibleSearchResults } from './command-search/visible-results'
import { SearchTabs } from './command-search/search-tabs'
import { useSearchEffect } from './command-search/use-search-effect'
import { usePostContinuation } from './command-search/use-post-continuation'
import { useSearchInputFocus } from './command-search/use-search-input-focus'
import { useTranslations } from '@/lib/i18n/use-translations'

interface CommandSearchProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isAdmin: boolean
  isAuthenticated: boolean
  onOpenShortcuts?: () => void
}

export function CommandSearch({
  open,
  onOpenChange,
  isAdmin,
  isAuthenticated,
  onOpenShortcuts,
}: CommandSearchProps) {
  const t = useTranslations()
  const { push } = useRouter()
  const [query, setQuery] = useState('')
  const [activeTab, setActiveTab] = useState<SearchTab>('all')
  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS)
  const [loading, setLoading] = useState(false)
  const featureFlags = useFeatureFlags()
  const tabsRef = useRef<HTMLFieldSetElement>(null)
  const { inputRef, setInputNode } = useSearchInputFocus()

  const searchTabs = getSearchTabs(featureFlags, isAuthenticated)

  useSearchEffect(query, activeTab, featureFlags.fediverse === true, setResults, setLoading)
  const postContinuation = usePostContinuation(query, activeTab, results, setResults)

  useEffect(() => {
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- focuses the search input after the dialog opens; the input mounts with the dialog, after the opening handler runs
    if (open) inputRef.current?.focus()
  }, [inputRef, open])

  const matchedShortcuts = getMatchingShortcuts(t, query, isAdmin, isAuthenticated, featureFlags)
  const visibleResults = results.searchKey === `${activeTab}\0${query}` ? results : EMPTY_RESULTS
  const showResults = hasVisibleSearchResults(activeTab, visibleResults, matchedShortcuts.length)

  if (!searchTabs.some(tab => tab.value === activeTab)) setActiveTab('all')

  // cmdk cancels Enter on everything in the dialog to run the selected result.
  function keepEnter(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Enter') event.stopPropagation()
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    keepEnter(event)
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const buttons = tabsRef.current?.querySelectorAll<HTMLButtonElement>('button')
    if (!buttons?.length) return

    const currentIndex = [...buttons].findIndex(b => b === document.activeElement)
    if (currentIndex === -1) return

    event.preventDefault()
    const next =
      event.key === 'ArrowRight'
        ? (currentIndex + 1) % buttons.length
        : (currentIndex - 1 + buttons.length) % buttons.length
    buttons[next]!.focus()
  }

  // Arrow key tab cycling — capture-phase listener so it runs before cmdk's keydown handlers
  // which otherwise swallow ArrowLeft/ArrowRight on focused [cmdk-item] elements.
  useEffect(() => {
    if (!open) return undefined

    function onKeyDown(event: KeyboardEvent) {
      // Re-focus the search input when Cmd+K / Ctrl+K is pressed while dialog is already open
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        event.stopPropagation()
        inputRef.current?.focus()
        return
      }

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      // Do not intercept during IME composition (Japanese/Korean candidate navigation)
      if (event.isComposing) return
      // Allow modifier+arrow for text selection (Shift) and word navigation (Ctrl/Meta/Alt)
      if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
      // Do not intercept when a tab button is focused (handleTabKeyDown handles it)
      if (tabsRef.current?.contains(document.activeElement as Node)) return
      // When the input is focused, only cycle tabs at the boundary of the text so
      // character-by-character cursor navigation still works in the middle of a word
      if (document.activeElement === inputRef.current) {
        const input = inputRef.current!
        const { selectionStart, selectionEnd, value } = input
        if (selectionStart !== selectionEnd) return // text selected — let browser handle
        if (event.key === 'ArrowLeft' && selectionStart !== 0) return
        if (event.key === 'ArrowRight' && selectionStart !== value.length) return
      }
      event.preventDefault()
      event.stopPropagation()
      function adjacent(prev: SearchTab) {
        const index = searchTabs.findIndex(tab => tab.value === prev)
        const delta = event.key === 'ArrowRight' ? 1 : -1
        return searchTabs[(index + delta + searchTabs.length) % searchTabs.length]!.value
      }
      setActiveTab(adjacent)
      recordFilter('command', 'tab', adjacent(activeTab))
    }

    // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- arrow keys, and a letter only with Ctrl or Cmd
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [activeTab, inputRef, open, searchTabs])

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <div>
        <CommandInput
          ref={setInputNode}
          placeholder={t('extracted.components.commandSearch.search_7f553822')}
          data-pw='search-input'
          value={query}
          onValueChange={setQuery}
        />
        <SearchTabs
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onKeyDown={handleTabKeyDown}
          tabsRef={tabsRef}
          tabs={searchTabs}
        />
        {showResults ? (
          <CommandList>
            <ResultGroups
              activeTab={activeTab}
              matchedShortcuts={matchedShortcuts}
              results={visibleResults}
              onOpenChange={onOpenChange}
              pushRoute={href => push(href)}
              onLoadMorePosts={postContinuation.handleLoadMore}
              canLoadMorePosts={postContinuation.canLoadMore}
              loadingMorePosts={postContinuation.loadingMore}
              postLoadError={postContinuation.loadError}
            />
          </CommandList>
        ) : (
          <output className='block py-6 text-center text-sm'>
            {loading
              ? t('extracted.components.commandSearch.searching_78c9d9f6')
              : visibleResults.failed
                ? (visibleResults.errorMessage ??
                  t('extracted.components.commandSearch.searchFailedPleaseTryAgain_46a6a88b'))
                : query.trim()
                  ? t('extracted.components.commandSearch.noResultsFound_7ecdbfee')
                  : t('extracted.components.commandSearch.typeToSearch_6552c370')}
          </output>
        )}
        {onOpenShortcuts ? (
          <div className='border-t p-1'>
            <Button
              type='button'
              variant='ghost'
              size='sm'
              data-pw='search-open-shortcuts'
              onClick={onOpenShortcuts}
              onKeyDown={keepEnter}
            >
              {t('extracted.lib.keyboardShortcuts.dialogTitle')}
            </Button>
          </div>
        ) : null}
      </div>
    </CommandDialog>
  )
}
