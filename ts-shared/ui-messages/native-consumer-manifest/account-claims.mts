import type { NativeConsumerManifestEntry } from './types.mts'

export const ACCOUNT_CLAIMS = [
  {
    key: 'extracted.api.landingPageMessages.slugTaken_f237ba04',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'extracted.my.audienceSelect.loggedInUsers_81dac12b', consumers: ['swift'] },
  {
    key: 'extracted.my.emailManager.invalidOrExpiredVerificationCode_9b5b98fe',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.my.friendRecommendationsList.connectYourFacebookXOrGithub_e3d61a65',
    consumers: ['dotnet'],
  },
  {
    key: 'extracted.my.friendRecommendationsList.noFriendRecommendationsAtThisTime_fb21db17',
    consumers: ['dotnet'],
  },
  {
    key: 'extracted.my.friendRecommendationsList.viaProviderlabel_3c6f79cf',
    consumers: ['dotnet'],
  },
  { key: 'extracted.my.mfaReauthDialog.reAuthenticate_3887afa4', consumers: ['dotnet', 'swift'] },
  {
    key: 'extracted.my.mfaReauthDialog.verifyYourIdentityToRemoveYour_e7d1fbdb',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.my.passkeyManager.addPasskey_ffc92f64',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.passkeyManager.failedToAddPasskey_ae611a4c',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.passkeyManager.failedToRemovePasskey_5c94cb38',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.passkeyManager.myPasskey_e8f5c02d',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.passkeyManager.passkeyAddedSuccessfully_6cfc7389',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.passkeyManager.passkeyRegistrationWasCancelled_230bcff5',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.passkeyManager.passkeyRemoved_11097d9d',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'extracted.my.passkeyManager.passkeys_c87ccdb4', consumers: ['dotnet', 'swift'] },
  {
    key: 'extracted.my.pointValuationsManager.pleaseEnterAValidValuePerPoint_67b38bc3',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.my.rewardsProgramStatusesManager.sinceMustBeBeforeUntil_a4745364',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.my.spendingCategoriesManager.pleaseEnterAValidAmount_010f1dd6',
    consumers: ['swift', 'dotnet'],
  },
  {
    key: 'extracted.my.totpManager.addAuthenticator_5e75b362',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.totpManager.authenticatorAddedSuccessfully_960de9d4',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.totpManager.authenticatorApps_f06f5e1d',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.totpManager.authenticatorRemoved_151cad93',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.totpManager.failedToRemoveAuthenticator_07cfc08f',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.totpManager.failedToStartSetup_7f474813',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.my.totpManager.failedToVerifyCode_eff1b93c',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'native.language.english', consumers: ['dotnet', 'swift'] },
  { key: 'native.language.french', consumers: ['dotnet', 'swift'] },
  { key: 'native.language.portuguese', consumers: ['dotnet', 'swift'] },
  { key: 'native.language.spanish', consumers: ['dotnet', 'swift'] },
  { key: 'settings.profileLinks.invalidHandle', consumers: ['dotnet', 'swift'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]
