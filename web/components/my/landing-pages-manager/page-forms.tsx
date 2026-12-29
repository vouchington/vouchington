'use client'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { LandingPageWithItems } from '@/types/landing-pages'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  LANDING_PAGE_SUBTITLE_MAX_LENGTH,
  LANDING_PAGE_TITLE_MAX_LENGTH,
} from '@ts-shared/utils/validation-core'
import { DeletePageButton } from './delete-page-button'
import { SlugInput, TextInput } from './page-form-inputs'
import { isAllowedSlug } from './slug'

interface CreatePageFormProps {
  loading: boolean
  newTitle: string
  newSlug: string
  newSubtitle: string
  onSubmit: (event: React.SubmitEvent<HTMLFormElement>) => void
  setNewTitle: (value: string) => void
  setNewSlug: (value: string) => void
  setNewSubtitle: (value: string) => void
}

export function CreatePageForm({
  loading,
  newTitle,
  newSlug,
  newSubtitle,
  onSubmit,
  setNewTitle,
  setNewSlug,
  setNewSubtitle,
}: CreatePageFormProps) {
  const t = useTranslations()
  return (
    <form
      onSubmit={onSubmit}
      className='space-y-3 rounded-lg border p-4'
    >
      <h2 className='text-lg font-semibold'>
        {t('extracted.landingPagesManager.pageForms.createNewPage_f2a50371')}
      </h2>
      <fieldset
        disabled={loading}
        className='grid min-w-0 gap-3 md:grid-cols-3'
      >
        <TextInput
          id='new-landing-page-title'
          maxLength={LANDING_PAGE_TITLE_MAX_LENGTH}
          label={t('extracted.landingPagesManager.pageForms.title_7e8cd205')}
          value={newTitle}
          onChange={setNewTitle}
          placeholder={t('extracted.landingPagesManager.pageForms.pageTitle_02660ffe')}
        />
        <SlugInput
          id='new-landing-page-slug'
          value={newSlug}
          onChange={setNewSlug}
          placeholder={t('extracted.landingPagesManager.pageForms.slug_cd03861f')}
        />
        <TextInput
          id='new-landing-page-subtitle'
          maxLength={LANDING_PAGE_SUBTITLE_MAX_LENGTH}
          label={t('extracted.landingPagesManager.pageForms.subtitle_383cd6c0')}
          value={newSubtitle}
          onChange={setNewSubtitle}
          placeholder={t('extracted.landingPagesManager.pageForms.optionalSubtitle_544e248f')}
        />
      </fieldset>
      <Button
        type='submit'
        loading={loading}
        disabled={loading || !isAllowedSlug(newSlug)}
        data-pw='landing-pages-create-button'
      >
        {t('extracted.landingPagesManager.pageForms.createLandingPage_e5d92193')}
      </Button>
    </form>
  )
}

interface PageDetailsFormProps {
  loading: boolean
  selectedPage: LandingPageWithItems
  title: string
  slug: string
  subtitle: string
  onSubmit: (event: React.SubmitEvent<HTMLFormElement>) => void
  onSetDefault: () => void
  onDelete: () => void
  setTitle: (value: string) => void
  setSlug: (value: string) => void
  setSubtitle: (value: string) => void
}

export function PageDetailsForm({
  loading,
  selectedPage,
  title,
  slug,
  subtitle,
  onSubmit,
  onSetDefault,
  onDelete,
  setTitle,
  setSlug,
  setSubtitle,
}: PageDetailsFormProps) {
  const t = useTranslations()
  return (
    <form
      onSubmit={onSubmit}
      className='space-y-3 rounded-lg border p-4'
    >
      <div className='flex items-center justify-between gap-3'>
        <h2 className='text-lg font-semibold'>
          {t('extracted.landingPagesManager.pageForms.pageDetails_86bbe3b1')}
        </h2>
        <div className='flex gap-2'>
          {!selectedPage.is_default ? (
            <Button
              data-pw='page-forms-make-default'
              type='button'
              variant='outline'
              onClick={onSetDefault}
              disabled={loading}
            >
              {t('extracted.landingPagesManager.pageForms.makeDefault_f43b9425')}
            </Button>
          ) : null}
          <DeletePageButton
            disabled={loading}
            onDelete={onDelete}
          />
        </div>
      </div>
      <fieldset
        disabled={loading}
        className='min-w-0 space-y-3'
      >
        <TextInput
          id='landing-page-title'
          maxLength={LANDING_PAGE_TITLE_MAX_LENGTH}
          label={t('extracted.landingPagesManager.pageForms.title_7e8cd205')}
          value={title}
          onChange={setTitle}
          placeholder={t('extracted.landingPagesManager.pageForms.pageTitle_02660ffe')}
        />
        <SlugInput
          id='landing-page-slug'
          value={slug}
          onChange={setSlug}
          placeholder={t('extracted.landingPagesManager.pageForms.pageSlug_5a1d7fb6')}
        />
        <div className='space-y-1'>
          <Label htmlFor='landing-page-subtitle'>
            {t('extracted.landingPagesManager.pageForms.subtitle_383cd6c0')}
          </Label>
          <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- LandingPageEditor holds the guard
            id='landing-page-subtitle'
            maxLength={LANDING_PAGE_SUBTITLE_MAX_LENGTH}
            value={subtitle}
            onChange={event => setSubtitle(event.target.value)}
            placeholder={t('extracted.landingPagesManager.pageForms.optionalSubtitle_544e248f')}
            className='min-h-24'
          />
        </div>
      </fieldset>
      <Button
        data-pw='page-forms-save-page-details'
        type='submit'
        loading={loading}
        disabled={loading || !isAllowedSlug(slug)}
      >
        {t('extracted.landingPagesManager.pageForms.savePageDetails_c382b016')}
      </Button>
    </form>
  )
}
