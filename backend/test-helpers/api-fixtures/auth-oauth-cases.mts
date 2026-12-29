import { nativeMfaPasskeyCases } from './native-mfa-passkey-cases.mts'
import { nativeOAuthBrokerApiFixtureCases } from './native-oauth-broker-cases.mts'
import { nativeReAuthApiFixtureCases } from './native-reauth-cases.mts'
import { nativeSessionMcpApiFixtureCases } from './native-session-mcp-cases.mts'
import { nativeSignInMethodCases } from './native-sign-in-method-cases.mts'
import { oauthAppApiFixtureCases } from './oauth-app-cases.mts'
import { oauthClientVerificationApiFixtureCases as oauthVerificationCases } from './oauth-client-verification-cases.mts'
import { oauthManagementApiFixtureCases } from './oauth-management-cases.mts'
import { fromCaseFile } from './resolve-case-file.mts'
import type { ResolvedApiFixtureCase } from './types.mts'

const caseRoot = 'backend/test-helpers/api-fixtures/'

export const authOAuthApiFixtureCases: ResolvedApiFixtureCase[] = [
  ...fromCaseFile(`${caseRoot}native-oauth-broker-cases.mts`, nativeOAuthBrokerApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-session-mcp-cases.mts`, nativeSessionMcpApiFixtureCases),
  ...fromCaseFile(`${caseRoot}native-mfa-passkey-cases.mts`, nativeMfaPasskeyCases),
  ...fromCaseFile(`${caseRoot}native-sign-in-method-cases.mts`, nativeSignInMethodCases),
  ...fromCaseFile(`${caseRoot}native-reauth-cases.mts`, nativeReAuthApiFixtureCases),
  ...fromCaseFile(`${caseRoot}oauth-management-cases.mts`, oauthManagementApiFixtureCases),
  ...fromCaseFile('backend/test-helpers/api-fixtures/oauth-app-cases.mts', oauthAppApiFixtureCases),
  ...fromCaseFile(`${caseRoot}oauth-client-verification-cases.mts`, oauthVerificationCases),
]
