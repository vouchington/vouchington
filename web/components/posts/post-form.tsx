'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PROOF_ACCEPT, validateProofFile } from '@/lib/api/client/post-proof-file'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ImagesFieldset } from './post-form-images-fieldset'
import { AdvancedOptions } from './post-form/advanced-options'
import { CommunitySelect } from './post-form/community-select'
import { ContentEditor } from './post-form/content-editor'
import { FormActions } from './post-form/form-actions'
import { HoneypotFields } from './post-form/honeypot-fields'
import { RelatedUrls } from './post-form/related-urls'
import { TitleField } from './post-form/title-field'
import { PostTypeFields } from './post-form/post-type-fields'
import { ReviewExperiencePicker } from './post-form/review-experience-picker'
import { PostSlugField } from './post-form/post-slug-field'
import { UsernameRetryDialog } from './post-form/username-retry-dialog'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { usePostFormController } from './post-form/use-post-form-controller'
import type { PostFormProps } from './post-form/types'

export function PostForm(props: PostFormProps) {
  const form = usePostFormController(props)
  const savedReviewExperiences =
    props.initialReviewExperiences?.[form.isAnonymous ? 'anonymous' : 'named']
  const t = useTranslations()
  const [touched, setTouched] = useState(false)
  const proofFileProblem = validateProofFile(form.proofFile)
  return (
    <>
      <form
        onSubmit={form.handleSubmit}
        onInput={() => setTouched(true)}
        className='space-y-4'
        data-pw='post-form'
      >
        <fieldset
          disabled={form.submit.isSubmitting}
          inert={form.submit.isSubmitting}
          className='min-w-0 space-y-4'
        >
          <TitleField
            contentLocked={form.contentLocked}
            setTitle={form.setTitle}
            title={form.title}
          />
          <PostSlugField
            initialSlug={form.post?.slug ?? ''}
            onSlugChange={form.handleSlugChange}
          />
          {!form.isEdit && !form.communitySlug && (
            <CommunitySelect
              communities={form.communityOptions}
              value={form.selectedCommunitySlug}
              onValueChange={form.handleSelectedCommunityChange}
            />
          )}
          <PostTypeFields
            contentLocked={form.contentLocked || form.experienceProfile.loading}
            experienceFieldErrors={form.experienceFieldErrors}
            clearExperienceFieldErrors={form.clearExperienceFieldErrors}
            experienceTemplateKey={form.experienceTemplateKey}
            discussions={form.discussions}
            postType={form.postType}
            reviews={form.reviews}
            saveToProfile={form.saveToProfile}
            savedExperience={props.post}
            approvedCardOptIn={form.experienceProfile.approvedCardOptIn}
            setExperienceTemplateKey={form.setExperienceTemplateKey}
            setSaveToProfile={form.setSaveToProfile}
            setStructuredData={form.setStructuredData}
            structuredData={form.structuredData}
            userFinancialProfile={form.experienceProfile.profile}
            currentUserId={form.currentUserId}
            currentUserName={form.currentUserName}
            experienceSubjectOptions={form.experienceSubjectOptions}
            selectedExperienceSubjectId={form.experienceProfile.selectedSubjectId}
            experienceProfileSubject={form.experienceProfileSubject}
            canManageExperienceProfile={form.canManageExperienceProfile}
            canSaveExperienceProfile={form.canSaveExperienceProfile}
            experienceProfileLoading={form.experienceProfile.loading}
            experienceProfileError={form.experienceProfile.error}
            onExperienceSubjectChange={form.experienceProfile.handleSubjectChange}
            onRetryExperienceProfile={form.experienceProfile.handleRetry}
          />
          {!form.isEdit && (form.postType === 'review' || form.postType === 'experience') && (
            <div className='space-y-2'>
              <Label htmlFor='post-proof-file'>{t('shared.proof.optionalFileLabel')}</Label>
              <p>{t('shared.proof.privacy')}</p>
              <Input
                key={form.experienceProfile.selectedSubjectId}
                id='post-proof-file'
                type='file'
                accept={PROOF_ACCEPT}
                onChange={event => form.setProofFile(event.target.files?.[0] ?? null)}
              />
              {proofFileProblem && <p role='alert'>{t('shared.proof.invalidFile')}</p>}
            </div>
          )}
          {form.postType === 'review' &&
            !form.contentLocked &&
            (!form.isEdit || props.initialReviewExperiences !== undefined) && (
              <ReviewExperiencePicker
                key={String(form.isAnonymous)}
                selected={form.selectedReviewExperiences}
                saved={savedReviewExperiences}
                preservedLinkCount={Math.max(
                  0,
                  (props.initialReviewExperienceCount ?? 0) - (savedReviewExperiences?.length ?? 0),
                )}
                onChange={form.handleReviewExperiencesChange}
                isAnonymous={form.isAnonymous}
              />
            )}
          <RelatedUrls urls={form.initialRelatedUrls} />
          <ImagesFieldset
            images={form.imageState.images}
            onImageUploaded={form.imageState.handleImageUploaded}
            setIsUploading={form.imageState.setIsUploading}
            moveImage={form.imageState.moveImage}
            updateCaption={form.imageState.updateCaption}
            removeImage={form.imageState.removeImage}
          />
          <ContentEditor
            activeTab={form.preview.activeTab}
            contentLocked={form.contentLocked}
            markdown={form.markdown}
            markdownLimit={form.markdownLimit}
            postType={form.postType}
            language={form.language}
            previewHtml={form.preview.previewHtml}
            previewLoading={form.preview.previewLoading}
            reviewCharCount={form.reviewMetrics.charCount}
            reviewSentenceCount={form.reviewMetrics.sentenceCount}
            reviewWordCount={form.reviewMetrics.wordCount}
            setActiveTab={form.preview.setActiveTab}
            setMarkdown={form.setMarkdown}
            textareaRef={form.textareaRef}
          />
          {form.postType !== 'comment' && (
            <AdvancedOptions
              anonymityLocked={form.anonymityLocked}
              broadcast={form.broadcast}
              isAdvancedOpen={form.isAdvancedOpen}
              isAnonymous={form.isAnonymous}
              language={form.language}
              isCommunityPost={form.audience.isCommunityPost}
              isPrivateCommunityPost={form.audience.isPrivateCommunityPost}
              post={form.post}
              privacy={form.privacy}
              setBroadcast={form.setBroadcast}
              setIsAdvancedOpen={form.setIsAdvancedOpen}
              setIsAnonymous={form.setIsAnonymous}
              setLanguage={form.setLanguage}
              setPrivacy={form.setPrivacy}
            />
          )}
        </fieldset>
        <HoneypotFields
          hpPhoneRef={form.hpPhoneRef}
          hpWebsiteRef={form.hpWebsiteRef}
        />
        {!form.isEdit && <TurnstileField turnstile={form.turnstile} />}
        <FormActions
          isEdit={form.isEdit}
          isSubmitting={form.submit.isSubmitting}
          onCancel={form.handleBack}
          disabled={
            form.submit.isSubmitting ||
            form.experienceProfile.loading ||
            form.imageState.isUploading ||
            proofFileProblem !== null ||
            !form.reviewMetrics.valid ||
            (!form.isEdit && !form.turnstile.token)
          }
        />
      </form>
      <UnsavedChangesGuard dirty={touched && !form.submit.isSaved} />
      <UsernameRetryDialog
        open={form.submit.usernameDialogOpen}
        onUsernameSet={form.submit.handleUsernameSet}
        onClose={form.submit.handleUsernameClose}
      />
    </>
  )
}
