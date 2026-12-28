'use client'
import { useEffect, useEffectEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  getListsContaining,
  searchMyLists,
  addListRssFeedItem,
  removeListRssFeedItem,
  addListPost,
  removeListPost,
} from '@/lib/api/client/lists'
import type { List as ListType } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import { QuickCreateList } from './quick-create-list'
import { toastError } from '@/lib/on-error'

export type AddToListItemType = 'rss_feed_item' | 'post'

export function AddToListDialog({
  open,
  onOpenChange,
  itemType,
  entityId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  itemType: AddToListItemType
  entityId: string
}) {
  const t = useTranslations()
  const itemLabelByType: Record<AddToListItemType, string> = {
    post: t('extracted.lists.addToListMenuItem.post_72231043'),
    rss_feed_item: t('extracted.lists.addToListMenuItem.feedItem_03b8b4e7'),
  }
  const itemLabel = itemLabelByType[itemType]
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set())
  const [lists, setLists] = useState<Pick<ListType, 'id' | 'name'>[] | null>(null)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  const reportLoadError = useEffectEvent((err: unknown) => {
    toastError(err, t('extracted.lists.addToListMenuItem.failedToLoadLists_674ce92a'))
  })

  useEffect(() => {
    let active = true
    Promise.all([getListsContaining(itemType, entityId), searchMyLists(100)])
      .then(([containing, myLists]) => {
        if (!active) return
        setCheckedIds(new Set(containing.list_ids))
        setLists(
          myLists.results
            .map(r => myLists.lists[r.id])
            .filter((l): l is ListType => l !== undefined),
        )
      })
      .catch((err: unknown) => {
        if (!active) return
        setLoadFailed(true)
        reportLoadError(err)
      })
    return () => {
      active = false
    }
  }, [itemType, entityId, loadAttempt])

  async function toggle(listId: string, checked: boolean) {
    if (pending.has(listId)) return
    setPending(prev => new Set([...prev, listId]))
    try {
      if (checked) {
        if (itemType === 'rss_feed_item') await addListRssFeedItem(listId, entityId)
        else await addListPost(listId, entityId)
        setCheckedIds(prev => new Set([...prev, listId]))
      } else {
        if (itemType === 'rss_feed_item') await removeListRssFeedItem(listId, entityId)
        else await removeListPost(listId, entityId)
        setCheckedIds(prev => {
          const s = new Set(prev)
          s.delete(listId)
          return s
        })
      }
    } catch (err) {
      toastError(err, t('extracted.lists.addToListMenuItem.failedToUpdateList_f082bff4'))
    } finally {
      setPending(prev => {
        const s = new Set(prev)
        s.delete(listId)
        return s
      })
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={creating || pending.size > 0 ? undefined : onOpenChange}
    >
      <DialogContent
        className='max-h-[90dvh] overflow-y-auto'
        data-pw='add-to-list-dialog'
      >
        <DialogHeader>
          <DialogTitle>{t('extracted.lists.addToListMenuItem.addToList_9d795f00')}</DialogTitle>
          <DialogDescription className='sr-only'>
            {t('extracted.lists.addToListMenuItem.chooseWhichOfYourListsInclude_0c9ee2c0', {
              itemLabel,
            })}
          </DialogDescription>
        </DialogHeader>
        {loadFailed ? (
          <div className='space-y-2'>
            <p className='text-sm text-muted-foreground'>
              {t('extracted.lists.addToListMenuItem.failedToLoadLists_674ce92a')}
            </p>
            <Button
              variant='outline'
              onClick={() => {
                setLoadFailed(false)
                setLoadAttempt(prev => prev + 1)
              }}
              data-pw='add-to-list-retry'
            >
              {t('extracted.app.error.tryAgain_d8b8392e')}
            </Button>
          </div>
        ) : lists === null ? (
          <p className='text-sm text-muted-foreground'>
            {t('extracted.lists.addToListMenuItem.loading_ba3bbbe1')}
          </p>
        ) : lists.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            {t('extracted.lists.addToListMenuItem.noListsYet_dab3692c')}
          </p>
        ) : (
          <ul
            className='space-y-2'
            data-pw='add-to-list-checklist'
          >
            {lists.map(list => (
              <li
                key={list.id}
                className='flex items-center gap-2'
              >
                <Checkbox
                  id={`list-${list.id}`}
                  checked={checkedIds.has(list.id)}
                  disabled={pending.has(list.id)}
                  onCheckedChange={(v: boolean | 'indeterminate') => {
                    void toggle(list.id, v === true)
                  }}
                />
                <Label
                  htmlFor={`list-${list.id}`}
                  className='cursor-pointer text-sm'
                >
                  {list.name}
                </Label>
              </li>
            ))}
          </ul>
        )}
        {lists !== null && (
          <QuickCreateList
            saving={creating}
            onSavingChange={setCreating}
            onCreated={list => {
              setLists(prev => [list, ...(prev ?? [])])
              void toggle(list.id, true)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
