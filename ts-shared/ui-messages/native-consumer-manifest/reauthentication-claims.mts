import type { NativeConsumerManifestEntry } from './types.mts'

export const REAUTHENTICATION_CLAIMS = [
  {
    key: 'extracted.auth.loginForm.unableToConnectPleaseTryAgain_a2f03233',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.unavailable',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.mfaReauthDialog.methodSelector.authenticatorApp_09a12ace',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.mfaReauthDialog.methodSelector.emailVerification_4d225196',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.mfaReauthDialog.verificationPanes.enterThe6DigitCodeFrom_a160dee6',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.mfaReauthDialog.verificationPanes.resend_1f948437',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.mfaReauthDialog.verificationPanes.sendCode_66a5b409',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.mfaReauthDialog.verificationPanes.verify_eea2745e',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.mfaReauthDialog.verificationPanes.verifying_2ec1ac7d',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.mfaReauthDialog.verificationPanes.weLlSendAVerificationCode_fc0ed3b9',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.passkeyManager.addPasskeyForm.createPasskey_fb92febd',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.passkeyManager.addPasskeyForm.passkeyNameOptional_0100d267',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.passkeyManager.passkeyList.confirm_eebdd24a',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.passkeyManager.passkeyList.remove_c3812fc4',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.authenticatorList.confirm_eebdd24a',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.authenticatorList.remove_c3812fc4',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.setupFlow.authenticatorNameOptional_4c1f1e74',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.setupFlow.enterThe6DigitCodeFrom_0fb3dfb0',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.setupFlow.orEnterThisCodeManually_bab8ed0c',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.setupFlow.scanThisQrCodeWithYour_65752db3',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.setupFlow.startSetup_76e684d8',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.totpManager.setupFlow.verifyAndSave_42090fcb',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'shared.rateLimit.retryLater', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'shared.reauthConfirmation.canceled', consumers: ['dotnet', 'swift'] },
  { key: 'shared.reauthConfirmation.chooseAnotherMethod', consumers: ['dotnet', 'swift'] },
  { key: 'shared.reauthConfirmation.expired', consumers: ['dotnet', 'swift'] },
  { key: 'shared.staffMfaBanner.body', consumers: ['dotnet', 'swift'] },
  { key: 'shared.staffMfaBanner.link', consumers: ['dotnet', 'swift'] },
  { key: 'shared.staffMfaBanner.title', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
