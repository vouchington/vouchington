'use client'
import { codeLabel } from '@/lib/i18n/code-label'
import { Button } from '@/components/ui/button'
import type { ProfileLink } from '@/types/user'
import { useTranslations } from '@/lib/i18n/use-translations'
import { PROFILE_LINK_TYPE_LABEL_KEYS } from '@/lib/i18n/code-labels/profile-link-type'

function getLinkDisplay(link: ProfileLink): string {
  if (link.link_type === 'url') return link.url ?? ''
  return link.handle ? `@${link.handle}` : ''
}

export function ProfileLinkRow({
  link,
  loading,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onEdit,
  onDelete,
}: {
  link: ProfileLink
  loading: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const t = useTranslations()
  return (
    <div className='flex flex-col gap-2 rounded-md border p-4 sm:flex-row sm:items-center sm:justify-between'>
      <div className='min-w-0 flex-1'>
        <div className='flex flex-wrap items-center gap-2 wrap-anywhere'>
          <span className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
            {codeLabel(PROFILE_LINK_TYPE_LABEL_KEYS, link.link_type, t)}
          </span>
          {link.name && <span className='text-sm font-medium'>{link.name}</span>}
        </div>
        <p className='truncate text-sm text-muted-foreground'>{getLinkDisplay(link)}</p>
      </div>
      <div className='flex flex-wrap gap-1'>
        <Button
          data-pw='profile-link-row-move-up'
          data-focus-move='up'
          variant='ghost'
          size='sm'
          onClick={onMoveUp}
          disabled={loading || !canMoveUp}
          aria-label={t('extracted.my.profileLinks.moveUp_c66feb5e')}
        >
          {t('extracted.my.profileLinks.text_d2e966bf')}
        </Button>
        <Button
          data-pw='profile-link-row-move-down'
          data-focus-move='down'
          variant='ghost'
          size='sm'
          onClick={onMoveDown}
          disabled={loading || !canMoveDown}
          aria-label={t('extracted.my.profileLinks.moveDown_40bb50da')}
        >
          {t('extracted.my.profileLinks.text_07a2abcd')}
        </Button>
        <Button
          data-pw='profile-link-row-edit'
          data-focus-return
          variant='ghost'
          size='sm'
          onClick={onEdit}
          disabled={loading}
          aria-label={t('extracted.my.profileLinkRow.editNameLink_4e8d2618', {
            name: link.name ?? codeLabel(PROFILE_LINK_TYPE_LABEL_KEYS, link.link_type, t),
          })}
        >
          {t('extracted.my.profileLinks.edit_464c4ffd')}
        </Button>
        <Button
          data-pw='profile-link-row-delete'
          variant='ghost'
          size='sm'
          onClick={onDelete}
          disabled={loading}
          aria-label={t('extracted.my.profileLinkRow.deleteNameLink_91d2344a', {
            name: link.name ?? codeLabel(PROFILE_LINK_TYPE_LABEL_KEYS, link.link_type, t),
          })}
        >
          {t('extracted.my.profileLinks.delete_e2d0a549')}
        </Button>
      </div>
    </div>
  )
}
