'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import { updateMyIdentity } from '@/lib/api/client'
import { isUsernameUUID } from '@ts-shared/utils/validation-core'
import type { ImagePlacementTuple, OAuthAccountInfo } from '@/types/user'
import type { UseDisplayNameFrom } from '@/types/my'
import { IdentityProfileImageSection } from './identity-profile-image-section'
import { IdentityDisplayNameSourceSection } from './identity-display-name-source-section'
import { IdentityUsernameSection } from './identity-username-section'
import { useAvailabilityCheck } from '@/hooks/use-availability-check'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  IMAGE_NOT_READY,
  IMAGE_NOT_READY_MESSAGE,
  IMAGE_PLACEMENT_LIMIT_MESSAGE,
  IMAGE_PLACEMENT_LIMIT_REACHED,
} from '@/lib/api/image-placement-limit'

interface Props {
  initialUsername: string | null
  initialProfileImageId: string | null
  initialProfileImagePlacement?: ImagePlacementTuple | null
  initialUseDisplayNameFrom: UseDisplayNameFrom
  initialFacebookAccount: OAuthAccountInfo | null
  hasOAuthAccount: boolean
}

export function IdentityForm({
  initialUsername,
  initialProfileImageId,
  initialProfileImagePlacement,
  initialUseDisplayNameFrom,
  initialFacebookAccount,
  hasOAuthAccount,
}: Props) {
  const t = useTranslations()
  const router = useRouter()
  const [username, setUsername] = useState(initialUsername ?? '')
  const [profileImageId, setProfileImageId] = useState(initialProfileImageId)
  const [profileImagePlacement, setProfileImagePlacement] = useState(initialProfileImagePlacement)
  const [useDisplayNameFrom, setUseDisplayNameFrom] =
    useState<UseDisplayNameFrom>(initialUseDisplayNameFrom)
  const [usernameLoading, setUsernameLoading] = useState(false)
  const [imageLoading, setImageLoading] = useState(false)
  const [displayNameLoading, setDisplayNameLoading] = useState(false)
  const usernameAvailability = useAvailabilityCheck('username')

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isUsernameUUID(username)) {
      onError(new Error('Username cannot be a UUID'), {
        fallback: t('extracted.my.identityForm.usernameCannotBeAUuid_b0564cf3'),
        tags: { form: 'my-identity' },
        skipSentry: true,
      })
      return
    }
    setUsernameLoading(true)
    try {
      await updateMyIdentity({ username })
      onSuccess(t('extracted.my.identityForm.usernameUpdated_89b1eb5b'))
      // Other sections of this page are built from the username, such as the fediverse address.
      router.refresh()
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.identityForm.failedToUpdateUsername_3e743bd6'),
        displayMessageByCode: { USERNAME_RESERVED: t('settings.usernameReserved') },
        tags: { form: 'my-identity' },
      })
    } finally {
      setUsernameLoading(false)
    }
  }

  async function handleRemoveImage() {
    setImageLoading(true)
    try {
      await updateMyIdentity({ profile_image_id: null })
      setProfileImageId(null)
      setProfileImagePlacement(null)
      onSuccess(t('extracted.my.identityForm.profileImageRemoved_0324d161'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.identityForm.failedToRemoveProfileImage_f815f3cb'),
        tags: { form: 'my-identity' },
      })
    } finally {
      setImageLoading(false)
    }
  }

  async function handleDisplayNameSourceChange(value: string) {
    if (
      value !== 'username' &&
      value !== 'facebook' &&
      value !== 'x' &&
      value !== 'apple' &&
      value !== 'google' &&
      value !== 'linkedin' &&
      value !== 'microsoft'
    )
      return
    setDisplayNameLoading(true)
    try {
      await updateMyIdentity({ use_display_name_from: value })
      setUseDisplayNameFrom(value)
      onSuccess(t('extracted.my.identityForm.displayNameSourceUpdated_f4f26310'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.identityForm.failedToUpdateDisplayNameSource_d5ee52e9'),
        tags: { form: 'my-identity' },
      })
    } finally {
      setDisplayNameLoading(false)
    }
  }

  async function handleImageUploaded(imageId: string) {
    try {
      await updateMyIdentity({ profile_image_id: imageId })
      setProfileImageId(imageId)
      setProfileImagePlacement(null)
      onSuccess(t('extracted.my.identityForm.profileImageUpdated_4f3a12a1'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.identityForm.failedToUpdateProfileImage_6fb576f7'),
        displayMessageByCode: {
          [IMAGE_NOT_READY]: t(IMAGE_NOT_READY_MESSAGE),
          [IMAGE_PLACEMENT_LIMIT_REACHED]: t(IMAGE_PLACEMENT_LIMIT_MESSAGE),
        },
        tags: { form: 'my-identity' },
      })
    }
  }

  const handleImageUploadStart = () => setImageLoading(true)
  const handleImageUploadEnd = () => setImageLoading(false)

  return (
    <div className='space-y-4'>
      <IdentityUsernameSection
        username={username}
        initialUsername={initialUsername}
        hasOAuthAccount={hasOAuthAccount}
        usernameLoading={usernameLoading}
        usernameAvailability={usernameAvailability}
        onUsernameChange={setUsername}
        onSubmit={handleSubmit}
      />

      <IdentityDisplayNameSourceSection
        initialUsername={initialUsername}
        initialFacebookAccount={initialFacebookAccount}
        useDisplayNameFrom={useDisplayNameFrom}
        displayNameLoading={displayNameLoading}
        onDisplayNameSourceChange={handleDisplayNameSourceChange}
      />

      <IdentityProfileImageSection
        handleImageUploadEnd={handleImageUploadEnd}
        handleImageUploadStart={handleImageUploadStart}
        handleImageUploaded={handleImageUploaded}
        handleRemoveImage={handleRemoveImage}
        imageLoading={imageLoading}
        profileImageId={profileImageId}
        profileImagePlacement={profileImagePlacement}
        username={username}
      />
    </div>
  )
}
