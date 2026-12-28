'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import onError, { onSuccess } from '@/lib/on-error'
import { ListImportCommunityDialog } from '@/components/lists/list-import-community-dialog'
import { useTranslations } from '@/lib/i18n/use-translations'
import { DeleteListButton } from '@/components/lists/delete-list-button'
import { EditListButton } from '@/components/lists/edit-list-button'
import type { List } from '@/types/api-responses'

interface ListPageActionsProps {
  list: Pick<List, 'id' | 'name' | 'description' | 'visibility'>
}

export function ListPageActions({ list }: ListPageActionsProps) {
  const t = useTranslations()
  const router = useRouter()
  const [importOpen, setImportOpen] = useState(false)

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/list/${list.id}`)
      onSuccess(t('extracted.actions.linkCopied_d12860c2'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.apiKeysManager.failedToCopyToClipboard_978a1dc5'),
        useServerMessage: false,
      })
    }
  }

  return (
    <div
      className='flex flex-wrap items-center gap-2'
      data-pw='list-page-actions'
    >
      <Button
        variant='outline'
        size='sm'
        onClick={copyLink}
        data-pw='list-copy-link'
      >
        {t('extracted.id.listPageActions.copyLink_dbf362d4')}
      </Button>
      <Button
        variant='outline'
        size='sm'
        onClick={() => setImportOpen(true)}
        data-pw='list-import-community'
      >
        {t('extracted.id.listPageActions.importFromCommunity_2da21151')}
      </Button>
      <EditListButton list={list} />
      <DeleteListButton listId={list.id} />
      <ListImportCommunityDialog
        listId={list.id}
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => router.refresh()}
      />
    </div>
  )
}
