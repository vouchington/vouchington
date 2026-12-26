'use client'

import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import Link from 'next/link'
import { ArrowLeft, ExternalLinkIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LandingPageItemEditor } from '@/components/my/landing-pages-manager/item-picker'
import { PageDetailsForm } from '@/components/my/landing-pages-manager/page-forms'
import { landingPageHref, landingPageNamedHref, myLandingPageHref } from '@/lib/links/entity-href'
import { useLandingPageEditorController } from './landing-page-editor-controller'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { LandingPageWithItems } from '@/types/landing-pages'
import type { LandingPageCandidatesResponseBody } from '@/types/api-responses'

interface Props {
  initialPage: LandingPageWithItems
  candidatesData: LandingPageCandidatesResponseBody
  username: string
}

export function LandingPageEditor({ initialPage, candidatesData, username }: Props) {
  const t = useTranslations()
  const ctrl = useLandingPageEditorController(initialPage, candidatesData)
  const guard = useUnsavedChanges(ctrl.dirty)
  const publicUrl = ctrl.page.is_default
    ? landingPageHref(username)
    : landingPageNamedHref(username, ctrl.page.slug)

  return (
    <div
      className='space-y-6'
      data-pw='landing-page-editor'
    >
      {ctrl.dirty && (
        <output className='text-sm font-medium'>{t('shared.landingPageEditor.unsaved')}</output>
      )}
      <AlertDialog
        open={guard.open}
        onOpenChange={open => {
          if (!open) guard.cancel()
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('shared.landingPageEditor.leaveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('shared.landingPageEditor.leaveDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('shared.landingPageEditor.stay')}</AlertDialogCancel>
            <AlertDialogAction onClick={guard.handleLeave}>
              {t('shared.landingPageEditor.leave')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className='flex items-start justify-between gap-4 pr-12'>
        <Button
          asChild
          variant='ghost'
          size='sm'
        >
          <Link
            href='/my/landing-pages'
            prefetch={false}
            data-pw='landing-page-editor-back'
          >
            <ArrowLeft className='mr-1 size-4' />
            {t('extracted.my.landingPageEditor.allPages_90354212')}
          </Link>
        </Button>
        <div className='flex flex-wrap justify-end gap-2'>
          <Button
            asChild
            variant='outline'
            size='sm'
          >
            <Link
              href={myLandingPageHref(ctrl.page, '/analytics')}
              prefetch={false}
              data-pw='landing-page-editor-analytics'
            >
              {t('extracted.my.landingPageEditor.analytics_94c116ee')}
            </Link>
          </Button>
          <Button
            asChild
            variant='outline'
            size='sm'
          >
            <a
              href={publicUrl}
              target='_blank'
              rel='noopener noreferrer'
              data-pw='landing-page-editor-preview'
            >
              <ExternalLinkIcon className='mr-1 size-4' />
              {t('extracted.my.landingPageEditor.preview_324b134f')}
            </a>
          </Button>
        </div>
      </div>

      <h1 className='text-2xl font-bold'>{t('shared.pageTitle.editLandingPage')}</h1>

      <PageDetailsForm
        loading={ctrl.loading}
        selectedPage={ctrl.page}
        title={ctrl.title}
        slug={ctrl.slug}
        subtitle={ctrl.subtitle}
        onSubmit={ctrl.handleSaveDetails}
        onSetDefault={ctrl.handleSetDefault}
        onDelete={ctrl.handleDelete}
        setTitle={ctrl.setTitle}
        setSlug={ctrl.setSlug}
        setSubtitle={ctrl.setSubtitle}
      />

      <LandingPageItemEditor
        loading={ctrl.loading}
        itemLimit={ctrl.itemLimit}
        hasNextPage={ctrl.hasNextPage}
        loadingCandidates={ctrl.loadingCandidates}
        candidatesError={ctrl.candidatesError}
        onLoadMore={ctrl.handleLoadMoreCandidates}
        addType={ctrl.addType}
        selectedCandidateId={ctrl.selectedCandidateId}
        selectedTopicId={ctrl.selectedTopicId}
        selectedGroupReviewIds={ctrl.selectedGroupReviewIds}
        selectedGroupReferralIds={ctrl.selectedGroupReferralIds}
        options={ctrl.itemOptions}
        linkLabel={ctrl.linkLabel}
        linkUrl={ctrl.linkUrl}
        onAddTypeChange={ctrl.handleSetAddType}
        setSelectedCandidateId={ctrl.setSelectedCandidateId}
        setSelectedTopicId={ctrl.setSelectedTopicId}
        setSelectedGroupReviewIds={ctrl.setSelectedGroupReviewIds}
        setSelectedGroupReferralIds={ctrl.setSelectedGroupReferralIds}
        setLinkLabel={ctrl.setLinkLabel}
        setLinkUrl={ctrl.setLinkUrl}
        onAddItem={ctrl.handleAddItem}
        onSaveItems={ctrl.handleSaveItems}
        draftItems={ctrl.draftItems}
        moveItem={ctrl.moveItem}
        removeItem={ctrl.removeItem}
        moveGroupEntry={ctrl.moveGroupEntry}
        removeGroupEntry={ctrl.removeGroupEntry}
      />
    </div>
  )
}
