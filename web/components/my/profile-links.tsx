'use client'

import { changedFields } from '@/lib/changed-fields'
import { ApiError } from '@vouchington/api-client'
import { useRowDrafts } from '@/hooks/use-row-drafts'
import { useState } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import { reportMissingEntry } from './report-missing-entry'
import { Button } from '@/components/ui/button'
import { useRowFocus, type RowTarget } from '@vouchington/react-focus'
import {
  createMyProfileLink,
  deleteMyProfileLink,
  reorderMyProfileLinks,
  updateMyProfileLink,
} from '@/lib/api/client'
import { ProfileLinkForm, type ProfileLinkFormData } from './profile-link-form'
import { ProfileLinkRow } from './profile-link-row'
import type { ProfileLink } from '@/types/user'
import { useTranslations } from '@/lib/i18n/use-translations'
interface Props {
  initialLinks: ProfileLink[]
}
export function ProfileLinks({ initialLinks }: Props) {
  const t = useTranslations()
  const [links, setLinks] = useState(initialLinks)
  const [showAddForm, setShowAddForm] = useState(false)
  const edits = useRowDrafts({ url: '', name: '', handle: '' })
  const [loading, setLoading] = useState(false)
  const [acting, setActing] = useState<RowTarget | null>(null)
  const rowFocus = useRowFocus({ editingId: edits.editingId, confirmingId: null, acting })
  const displayMessageByCode = {
    PROFILE_LINK_HANDLE_INVALID: t('settings.profileLinks.invalidHandle'),
  }
  const addFocus = useRowFocus({ editingId: showAddForm ? 'new' : null, confirmingId: null })
  async function handleCreate(data: ProfileLinkFormData) {
    setLoading(true)
    try {
      const { profile_link: link } = await createMyProfileLink(data)
      setLinks(prev => [...prev, link])
      setShowAddForm(false)
      onSuccess(t('extracted.my.profileLinks.profileLinkAdded_f8ee6d85'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.profileLinks.failedToAddLink_eb8d49b3'),
        displayMessageByCode,
        tags: { form: 'my-profile-links' },
      })
    } finally {
      setLoading(false)
    }
  }
  async function handleUpdate(
    original: ProfileLink,
    // The kind of a link cannot change, so the server refuses the field.
    { link_type: _linkType, ...data }: ProfileLinkFormData,
  ) {
    setLoading(true)
    try {
      const linkId = original.id
      const { profile_link: updated } = await updateMyProfileLink(
        linkId,
        changedFields({ ...original, url: original.url ?? undefined }, data),
      )
      setLinks(prev => prev.map(l => (l.id === linkId ? updated : l)))
      edits.discard(linkId)
      onSuccess(t('extracted.my.profileLinks.profileLinkUpdated_77ed45b7'))
    } catch (err) {
      if (reportMissingEntry(err, t)) return
      onError(err, {
        fallback: t('extracted.my.profileLinks.failedToUpdateLink_9a4cc50c'),
        displayMessageByCode,
        tags: { form: 'my-profile-links' },
      })
    } finally {
      setLoading(false)
    }
  }
  async function handleDelete(linkId: string) {
    setLoading(true)
    setActing({ rowId: linkId, selector: 'button:not(:disabled)' })
    try {
      await deleteMyProfileLink(linkId)
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) {
        onError(err, {
          fallback: t('extracted.my.profileLinks.failedToRemoveLink_dadf1223'),
          tags: { form: 'my-profile-links' },
        })
        return
      }
    } finally {
      setLoading(false)
      setActing(null)
    }
    edits.discard(linkId)
    setLinks(prev => prev.filter(l => l.id !== linkId))
    onSuccess(t('extracted.my.profileLinks.profileLinkRemoved_ee75df75'))
  }
  async function handleMove(index: number, direction: 'up' | 'down') {
    const target = direction === 'up' ? index - 1 : index + 1
    const newLinks = [...links]
    const moved = newLinks.splice(index, 1)[0]!
    newLinks.splice(target, 0, moved)
    setLinks(newLinks)
    setActing({ rowId: moved.id, selector: `[data-focus-move="${direction}"]:not(:disabled)` })
    setLoading(true)
    try {
      await reorderMyProfileLinks({ ids: newLinks.map(link => link.id) })
    } catch (err) {
      setLinks(links)
      // The editor always sends its complete list. A rejected order can mean
      // another session changed the set of links since the editor loaded.
      const stale = err instanceof ApiError && err.status === 400
      onError(err, {
        fallback: stale
          ? t('settings.contentChanged')
          : t('extracted.my.profileLinks.failedToReorderLinks_2ba22b75'),
        useServerMessage: !stale,
        tags: { form: 'my-profile-links' },
      })
    } finally {
      setLoading(false)
      setActing(null)
    }
  }

  return (
    <div
      ref={rowFocus}
      className='space-y-4'
    >
      <h2 className='text-lg font-semibold'>
        {t('extracted.my.profileLinks.profileLinks_38ab5b4c')}
      </h2>

      {links.length === 0 && !showAddForm && (
        <p className='text-sm text-muted-foreground'>
          {t('extracted.my.profileLinks.noLinksYetAddYourFirst_caa3663f')}
        </p>
      )}

      <ul className='space-y-2'>
        {links.map((link, index) => (
          <li
            key={link.id}
            data-focus-row={link.id}
          >
            {edits.editingId === link.id ? (
              <ProfileLinkForm
                link={link}
                edit={edits}
                onSubmit={data => handleUpdate(link, data)}
                onCancel={() => edits.discard(link.id)}
                loading={loading}
              />
            ) : (
              <ProfileLinkRow
                link={link}
                loading={loading}
                canMoveUp={index > 0}
                canMoveDown={index < links.length - 1}
                onMoveUp={() => handleMove(index, 'up')}
                onMoveDown={() => handleMove(index, 'down')}
                onEdit={() =>
                  edits.open(link.id, {
                    url: link.url ?? '',
                    handle: link.handle ?? '',
                    name: link.name ?? '',
                  })
                }
                onDelete={() => handleDelete(link.id)}
              />
            )}
          </li>
        ))}
      </ul>

      <div ref={addFocus}>
        <div data-focus-row='new'>
          {showAddForm ? (
            <ProfileLinkForm
              onSubmit={handleCreate}
              onCancel={() => setShowAddForm(false)}
              loading={loading}
            />
          ) : (
            <Button
              data-pw='profile-links-add-link'
              variant='outline'
              onClick={() => setShowAddForm(true)}
            >
              {t('extracted.my.profileLinks.addLink_dfe9ca4d')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
