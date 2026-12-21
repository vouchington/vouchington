'use client'

import { useMenuDialog } from '@/components/ui/menu-dialog'
import { Button } from '@/components/ui/button'
import * as Sentry from '@sentry/nextjs'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import { UsernameRequiredDialog } from '@/components/shared/username-required-dialog'
import { NewsCommunityDiscussionDialog } from './news-community-discussion-dialog'
import { useNewsCommunityDiscussionAction } from './use-news-community-discussion-action'
import type {
  NewsCommunityDiscussionTarget,
  NewsCommunityDiscussionUrl,
} from './community-discussion-types'
import { useTranslations } from '@/lib/i18n/use-translations'

interface NewsCommunityDiscussionActionProps {
  fixedCommunity?: NewsCommunityDiscussionTarget
  itemTitle?: string | null
  onCreated?: (href: string) => void
  relatedUrls: NewsCommunityDiscussionUrl[]
  variant: 'button' | 'menu-item'
}

export function NewsCommunityDiscussionAction(props: NewsCommunityDiscussionActionProps) {
  return props.variant === 'menu-item' ? (
    <DiscussionMenuItem {...props} />
  ) : (
    <DiscussionAction {...props} />
  )
}

function DiscussionMenuItem(props: NewsCommunityDiscussionActionProps) {
  const { fixedCommunity } = props
  const t = useTranslations()
  const menu = useMenuDialog()
  const StartDiscussionIcon = EntityActionIcons.startDiscussion
  return (
    <DropdownMenuItem
      data-pw='news-community-discuss-menu-item'
      onSelect={() =>
        menu.open(
          <DiscussionAction
            {...props}
            onClose={menu.handleClose}
          />,
        )
      }
    >
      <StartDiscussionIcon />
      {fixedCommunity
        ? t('extracted.news.newsCommunityDiscussionAction.discussInName_6ac54cae', {
            name: fixedCommunity.name,
          })
        : t('extracted.news.newsCommunityDiscussionAction.discussWithCommunity_72bb9e29')}
    </DropdownMenuItem>
  )
}

function DiscussionAction({
  fixedCommunity,
  itemTitle,
  onCreated,
  relatedUrls,
  onClose,
}: NewsCommunityDiscussionActionProps & { onClose?: () => void }) {
  const t = useTranslations()
  const {
    open,
    communities,
    hasLoadedCommunities,
    communitySlug,
    setCommunitySlug,
    isLoadingCommunities,
    isSubmitting,
    quotaError,
    usernameDialogOpen,
    turnstile,
    openDialog,
    handleOpenChange,
    handleUsernameSet,
    handleUsernameClose,
    submit,
  } = useNewsCommunityDiscussionAction({
    fixedCommunity,
    itemTitle,
    onCreated,
    relatedUrls,
    onClose,
  })
  const StartDiscussionIcon = EntityActionIcons.startDiscussion

  const usernameDialog = (
    <UsernameRequiredDialog
      open={usernameDialogOpen}
      onUsernameSet={handleUsernameSet}
      onClose={handleUsernameClose}
      title={t('extracted.news.newsCommunityDiscussionAction.createAUsernameToStartA_29ac2bb4')}
      submitLabel={t('extracted.news.newsCommunityDiscussionAction.createUsernameDiscuss_29677f55')}
    />
  )

  const dialog = (
    <NewsCommunityDiscussionDialog
      fixedCommunity={fixedCommunity}
      open={open}
      communities={communities}
      hasLoadedCommunities={hasLoadedCommunities}
      communitySlug={communitySlug}
      isLoadingCommunities={isLoadingCommunities}
      isSubmitting={isSubmitting}
      quotaError={quotaError}
      turnstile={turnstile}
      onOpenAutoFocus={onClose ? openDialog : undefined}
      onOpenChange={handleOpenChange}
      onCommunitySlugChange={setCommunitySlug}
      onSubmit={() => submit().catch(Sentry.captureException)}
    />
  )

  if (onClose)
    return (
      <>
        {dialog}
        {usernameDialog}
      </>
    )

  return (
    <>
      <div className='pl-1'>
        <Button
          data-pw='news-community-discussion-action-discuss'
          variant='ghost'
          size='sm'
          className='min-h-[44px] px-2 text-xs text-muted-foreground hover:text-foreground'
          onClick={openDialog}
        >
          <StartDiscussionIcon data-icon='inline-start' />
          {t('extracted.news.newsCommunityDiscussionAction.discuss_3df75fc7')}
        </Button>
      </div>
      {dialog}
      {usernameDialog}
    </>
  )
}
