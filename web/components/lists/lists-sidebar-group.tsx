'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { BookMarked, Plus } from 'lucide-react'
import * as Sentry from '@sentry/nextjs'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { isActivePath } from '@/lib/utils/path'
import { searchMyLists } from '@/lib/api/client/lists'
import { listHref } from '@/lib/links/entity-href'
import type { List } from '@/types/api-responses'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'
import { applyListChange, onListChange } from '@/lib/lists/list-changes'
import { useCreateListDialog } from './use-create-list-dialog'

export function ListsSidebarGroup() {
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const pathname = usePathname()
  const { dialog, openDialog } = useCreateListDialog()
  const [myLists, setMyLists] = useState<List[]>([])

  useEffect(() => {
    let cancelled = false
    searchMyLists(10)
      .then(result => {
        if (!cancelled) {
          const lists = result.results.flatMap(r =>
            result.lists[r.id] != null ? [result.lists[r.id] as List] : [],
          )
          const fetchedIds = new Set(lists.map(l => l.id))
          setMyLists(prev => {
            const prepended = prev.filter(l => !fetchedIds.has(l.id))
            return [...prepended, ...lists]
          })
        }
      })
      .catch(Sentry.captureException)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => onListChange(change => setMyLists(prev => applyListChange(prev, change))), [])

  return (
    <SidebarGroup data-pw='sidebar-group-lists'>
      <SidebarGroupLabel>
        <Link
          href='/my/lists'
          prefetch={false}
          data-pw='sidebar-nav-my-lists'
        >
          {t('extracted.lists.listsSidebarGroup.myLists_94de1d96')}
        </Link>
        <SidebarMenuButton
          type='button'
          size='sm'
          onClick={openDialog}
          disabled={!didHydrate}
          aria-label={t('extracted.lists.listsSidebarGroup.createNewList_3fb9aa9b')}
          data-pw='sidebar-create-list'
        >
          <Plus />
        </SidebarMenuButton>
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {myLists.map(list => (
            <SidebarMenuItem key={list.id}>
              <SidebarMenuButton
                asChild
                isActive={isActivePath(pathname, listHref(list))}
              >
                <Link
                  href={listHref(list)}
                  prefetch={false}
                  title={list.name}
                >
                  <BookMarked />
                  <span className='truncate'>{list.name}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
      {dialog}
    </SidebarGroup>
  )
}
