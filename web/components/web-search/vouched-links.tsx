'use client'

import { VouchNoteEditor } from './vouch-note-editor'
import { useLayoutEffect, useRef, useState, useTransition } from 'react'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { useRouter } from 'next/navigation'
import { ListFiltersSortSelect } from '@/components/shared/list-filters-sort-select'
import { ClientSearchForm } from '@/components/shared/client-search-form'
import { Button } from '@/components/ui/button'
import { RelationPages } from '@/components/users/relation-pages'
import { RelationRow } from '@/components/users/relation-row'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import type { VouchedLink, VouchedLinksPage } from '@/types/api-responses'
import { LinkPreview } from './web-search-result-item'
import { VouchLinkButton } from './vouch-link-button'

type Props = { initialData: VouchedLinksPage; query: string; sort: 'newest' | 'oldest' }

export function VouchedLinks({ initialData, query, sort }: Props) {
  const t = useTranslations()
  const locale = useUiLocale()
  const router = useRouter()
  const [removed, setRemoved] = useState<VouchedLink[]>([])
  const [notes, setNotes] = useState<Record<string, string | null>>({})
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const restored = useRef<string | null>(null)
  const [refreshing, startRefresh] = useTransition()

  useLayoutEffect(() => {
    if (refreshing || !restored.current || !list.current) return
    const row = Array.from(list.current.querySelectorAll<HTMLElement>('[data-focus-row]')).find(
      item => item.dataset.focusRow === restored.current,
    )
    const target = row ?? list.current
    restored.current = null
    target.focus()
  }, [refreshing, revision])

  const search = t('shared.webSearch.vouch.search')

  async function change(row: VouchedLink, remove?: (id: string) => void) {
    if (saving) return
    setSaving(true)
    try {
      if (remove) {
        await unbookmarkEntity('url', row.id, 'vouch')
        remove(row.id)
        setRemoved(previous => [
          { ...row, note: row.id in notes ? notes[row.id]! : row.note },
          ...previous,
        ])
        setNotes(previous => ({ ...previous, [row.id]: null }))
      } else {
        await bookmarkEntity('url', row.id, 'vouch')
        restored.current = row.id
        startRefresh(() => {
          setRemoved(previous => previous.filter(item => item.id !== row.id))
          setRevision(value => value + 1)
          router.refresh()
        })
        return
      }
      router.refresh()
    } catch (err) {
      onError(err, { fallback: t('shared.webSearch.vouch.failed') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className='min-w-0 space-y-4'>
      <BookmarkPageHeader
        routeKey='urls/vouched'
        actions={
          <VouchLinkButton
            onChange={urlId => {
              setNotes(({ [urlId]: _saved, ...remaining }) => remaining)
              setRevision(value => value + 1)
              setRemoved(previous => previous.filter(item => item.id !== urlId))
            }}
          />
        }
      />
      <div className='flex flex-wrap items-center gap-3'>
        <ClientSearchForm
          className='min-w-0 flex-auto'
          searchKind='web-search'
          searchParamName='query'
          defaultValue={query}
          label={search}
          placeholder={search}
        />
        <ListFiltersSortSelect
          value={sort}
          options={[
            { value: 'newest', label: t('extracted.admin.reportsClient.newestFirst_ffb6f576') },
            { value: 'oldest', label: t('extracted.admin.reportsClient.oldestFirst_6e2ebdab') },
          ]}
          onValueChange={value => {
            const params = new URLSearchParams({ sort: value })
            if (query) params.set('query', query)
            router.push(`/my/urls/vouched?${params.toString()}`, { scroll: false })
          }}
        />
      </div>
      <p className='text-xs text-muted-foreground'>{t('shared.webSearch.siteHint')}</p>
      {removed.map(row => (
        <div
          key={row.id}
          className='flex flex-wrap items-center gap-2'
        >
          <output className='wrap-anywhere'>
            {t('shared.webSearch.vouch.removed', { link: row.title ?? row.url })}
            {row.note && <span className='block'>{t('shared.webSearch.vouch.noteRemoved')}</span>}
          </output>
          <Button
            variant='outline'
            disabled={saving || refreshing}
            onClick={() => change(row)}
            data-pw='vouched-link-undo'
          >
            {t('shared.webSearch.vouch.undo')}
          </Button>
        </div>
      ))}
      <div
        ref={list}
        tabIndex={-1}
        data-pw='vouched-links-list'
        className='rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring'
      >
        <RelationPages
          key={revision}
          initialData={initialData}
          endpoint='/api/v1/my/url-vouches'
          params={{ query, sort }}
          emptyTitle={t('extracted.webSearch.webSearchListClient.noResultsFound_7d7e3605')}
          emptyDescription={t(
            query
              ? 'extracted.webSearch.webSearchListClient.tryADifferentSearchQuery_67989328'
              : 'shared.webSearch.vouch.explanation',
          )}
        >
          {(rows, remove) => (
            <div className='divide-y divide-border rounded-lg bg-card px-4'>
              {rows.map(row => (
                <RelationRow
                  key={row.id}
                  id={row.id}
                >
                  <div className='min-w-0 space-y-1 py-3'>
                    <LinkPreview
                      url={row.url}
                      title={row.title}
                      description={row.description}
                      hostname={row.hostname}
                    />
                    <VouchNoteEditor
                      id={row.id}
                      note={row.id in notes ? notes[row.id]! : row.note}
                      disabled={saving || refreshing}
                      onSave={note => setNotes(previous => ({ ...previous, [row.id]: note }))}
                    />
                    <div className='flex flex-wrap items-center justify-between gap-2'>
                      <time
                        className='text-xs text-muted-foreground'
                        dateTime={row.created_at}
                      >
                        {new Date(row.created_at).toLocaleDateString(locale, {
                          dateStyle: 'medium',
                          timeZone: 'UTC',
                        })}
                      </time>
                      <Button
                        variant='outline'
                        size='touchSm'
                        disabled={saving || refreshing}
                        onClick={() => change(row, remove)}
                        data-pw='vouched-link-remove'
                      >
                        {t('shared.profile.remove')}
                      </Button>
                    </div>
                  </div>
                </RelationRow>
              ))}
            </div>
          )}
        </RelationPages>
      </div>
    </div>
  )
}
